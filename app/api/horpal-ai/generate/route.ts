import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { paywallErrorResponse, requirePillarAccess } from '../../../../lib/server/paywall';
import {
  cfChatCompletion,
  cfGenerateImage,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '../../../../lib/cloudflare-ai';
import { callGroqChat } from '../../../../lib/ai/persona/groq';
import { uploadMediaObject } from '../../../../lib/media-storage';

export const maxDuration = 60;

const PERSONA_SYSTEM_PROMPTS: Record<string, string> = {
  general:
    'You are operating in ⚡ General Genius mode: provide crystal-clear, comprehensive, executive-grade answers with structured headings, actionable bullet points, and practical examples.',
  code_architect:
    'You are operating in 💻 Full-Stack Code Architect mode: design production-ready software architectures, clean TypeScript/Next.js/Python/SQL code, security best practices, and step-by-step implementation blueprints.',
  business_strategist:
    'You are operating in 📈 Business & Marketing Strategist mode: craft high-converting sales funnels, viral ad scripts, pricing models, revenue projections, and African + global digital growth strategies.',
  exam_tutor:
    'You are operating in 🎓 Exam & Academic Tutor mode: break down complex university, professional, STEM, finance, and law topics into intuitive step-by-step explanations, worked formulas, memory frameworks, and practice questions with solutions.',
};

export async function POST(req: Request) {
  try {
    // Server-side Pillar 3 license check (live from public.profiles) - the AI engine is never
    // reachable by an unpaid, expired, or anonymous caller, whatever the browser UI shows.
    let adminClient: any = null;
    let authedUserId = 'studio';
    try {
      const access = await requirePillarAccess(req, 3);
      adminClient = access.admin;
      authedUserId = access.user.id;
    } catch (accessErr) {
      return paywallErrorResponse(accessErr);
    }

    const { prompt, mode, persona, userProfile, tier } = await req.json();
    const apiKey = process.env.MAGIC_HOUR_API_KEY;

    const userFirstName = (userProfile?.first_name || '').trim();
    const userFullName = (userProfile?.full_name || userFirstName || '').trim();
    const userHandle = (userProfile?.username || '').replace(/^@+/, '').trim();
    const personalizationContext = userFirstName
      ? ` The authenticated user you are assisting is ${userFullName} (First Name: "${userFirstName}"${
          userHandle ? `, Username: "@${userHandle}"` : ''
        }, Active Plan: "${(tier || 'pro').toUpperCase()}"). Address ${userFirstName} naturally by their real name during conversations and tailor your strategies specifically to their goals.`
      : '';

    const personaInstruction =
      PERSONA_SYSTEM_PROMPTS[persona || 'general'] || PERSONA_SYSTEM_PROMPTS.general;

    // Determine if text or image/video based on prompt
    const lowerPrompt = (prompt || '').toLowerCase();
    const isMediaRequest =
      mode === 'image' ||
      mode === 'video' ||
      /^(generate|create|render)\s+(an?\s+)?(ai\s+)?(image|photo|picture|video|clip|animation)\b/i.test(
        String(prompt || '').trim()
      );
    const isTextOnly = !isMediaRequest || lowerPrompt.includes('prompt');

    if (isTextOnly) {
      let adminCustomPrompt = '';
      try {
        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (supabaseUrl && serviceKey) {
          const sb = adminClient || createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
          const { data: settingsRow } = await sb
            .from('platform_settings')
            .select('pillar3_custom_system_prompt')
            .eq('id', 1)
            .maybeSingle();
          if (settingsRow?.pillar3_custom_system_prompt) {
            adminCustomPrompt = ` Additional Administrator Knowledge & System Directives: ${settingsRow.pillar3_custom_system_prompt.trim()}`;
          }
        }
      } catch (_) {}

      const systemPrompt = `You are HorPal AI Studio (horpal.com), HorPal's flagship executive neural AI engine.${personalizationContext} ${personaInstruction}${adminCustomPrompt} Never mention internal infrastructure or third-party AI vendors. When asked for an "AI Video Studio Prompt", generate a rich, copy-ready Master Video Production Prompt including: Scene Concept, Camera Movement & Lens, Lighting & Atmosphere, Master Text-to-Video Prompt, and Negative Prompt.`;

      let generatedText = '';

      // 1. Primary: Cloudflare Workers AI (ultra-fast, resilient)
      if (isCloudflareAiConfigured()) {
        const cfRes = await cfChatCompletion({
          systemPrompt,
          messages: [{ role: 'user', content: String(prompt || '') }],
          maxTokens: 1200,
          temperature: 0.7,
          timeoutMs: 28000,
          models: [
            '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
            '@cf/meta/llama-4-scout-17b-16e-instruct',
            '@cf/meta/llama-3.1-8b-instruct-fast',
            '@cf/google/gemma-4-26b-a4b-it',
          ],
          adminClient,
        });
        if (cfRes.ok && cfRes.content) {
          generatedText = sanitizeWhiteLabelText(cfRes.content);
        }
      }

      // 2. Failover A: Groq (with built-in Cloudflare fallback)
      if (!generatedText && process.env.GROQ_API_KEY) {
        const groqReply = await callGroqChat({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: String(prompt || '') },
          ],
          maxTokens: 1200,
          temperature: 0.7,
        });
        if (groqReply) generatedText = sanitizeWhiteLabelText(groqReply);
      }

      // 3. Failover B: OpenAI (if configured)
      if (!generatedText && process.env.OPENAI_API_KEY) {
        try {
          const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: String(prompt || '') },
              ],
            }),
          });
          if (openaiRes.ok) {
            const openaiData = await openaiRes.json();
            generatedText = sanitizeWhiteLabelText(openaiData?.choices?.[0]?.message?.content || '');
          }
        } catch (err) {
          console.error('[horpal-ai] secondary LLM failed:', err);
        }
      }

      // 4. Last-resort fallback
      if (!generatedText) {
        try {
          const pollRes = await fetch('https://text.pollinations.ai/openai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: 'openai',
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: String(prompt || '') },
              ],
            }),
          });
          if (pollRes.ok) {
            const pollData = await pollRes.json();
            generatedText = sanitizeWhiteLabelText(pollData?.choices?.[0]?.message?.content || '');
          }
        } catch (_) {}
      }

      if (!generatedText) {
        generatedText =
          "I'm having trouble processing your request right now. Please try again in a moment.";
      }

      return NextResponse.json({
        isText: true,
        content: generatedText,
        reply: generatedText,
        success: true,
      });
    }

    const isVideo =
      mode === 'video' ||
      lowerPrompt.includes('video') ||
      lowerPrompt.includes('clip') ||
      lowerPrompt.includes('animation') ||
      lowerPrompt.includes('render');

    let cleanPrompt = String(prompt || '')
      .replace(/^(?:generate|create|render)\s+(?:an?\s+)?(?:ai\s+)?(?:image|video|photo|picture|clip)(?:\s+of)?\s*/i, '')
      .trim();
    if (!cleanPrompt) {
      if (isVideo) {
        cleanPrompt =
          'A breathtaking 4K cinematic aerial shot of a futuristic neon metropolis at golden hour, ultra-detailed, smooth camera motion';
      } else {
        cleanPrompt =
          'Ultra-luxury futuristic digital portrait, cinematic lighting, 8k photorealistic';
      }
    }

    // Call Primary Visual Engine first when configured
    let endpoint = 'https://api.magichour.ai/v1/ai-image-generator';
    let bodyPayload: any = {
      name: `HorPal AI Image`,
      image_count: 1,
      orientation: 'landscape',
      style: {
        prompt: cleanPrompt,
      },
    };

    if (isVideo) {
      endpoint = 'https://api.magichour.ai/v1/text-to-video';
      bodyPayload = {
        name: `HorPal AI Video`,
        end_seconds: 5,
        orientation: 'landscape',
        style: {
          prompt: cleanPrompt,
        },
      };
    }

    let response: Response | undefined;
    if (apiKey) {
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(bodyPayload),
          signal: AbortSignal.timeout(18000),
        });
      } catch (err) {
        console.warn('[horpal-ai] primary visual engine unreachable, failing over:', err);
      }
    }

    if (!apiKey || !response?.ok) {
      if (!isVideo) {
        // Automatic Dual-Engine Failover -> Cloudflare Workers AI FLUX.1 [schnell]
        if (isCloudflareAiConfigured()) {
          const cfImg = await cfGenerateImage({
            prompt: cleanPrompt,
            steps: 4,
            outputFormat: 'webp',
            width: 1024,
            adminClient,
          });
          if (cfImg.ok && cfImg.buffer) {
            const imgCt = cfImg.contentType || 'image/webp';
            const imgExt = cfImg.extension || (imgCt === 'image/jpeg' ? 'jpg' : 'webp');
            let imageUrl: string | null = null;
            if (adminClient) {
              const uploaded = await uploadMediaObject(adminClient, {
                bucket: 'public-assets',
                path: `studio/${authedUserId}/${Date.now()}.${imgExt}`,
                body: cfImg.buffer,
                contentType: imgCt,
              });
              if (uploaded.ok && uploaded.publicUrl) {
                imageUrl = uploaded.publicUrl;
              }
            }
            if (!imageUrl) {
              imageUrl = `data:${imgCt};base64,${cfImg.buffer.toString('base64')}`;
            }
            return NextResponse.json({
              isText: false,
              id: `studio-${Date.now()}`,
              type: 'image',
              instantUrl: imageUrl,
              message: `Generated HorPal AI Studio Visual for: "${cleanPrompt}"`,
            });
          }
        }

        const fallbackUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
          cleanPrompt
        )}?width=1024&height=1024&nologo=true&seed=${Date.now()}`;
        return NextResponse.json({
          isText: false,
          id: `fallback-${Date.now()}`,
          type: 'image',
          instantUrl: fallbackUrl,
          message: `Generated AI Studio Visual for: "${cleanPrompt}"`,
        });
      } else {
        const keyframePrompt = cleanPrompt + ', cinematic 4k film still, anamorphic lens';
        let keyframeUrl: string | null = null;

        if (isCloudflareAiConfigured()) {
          const cfKf = await cfGenerateImage({
            prompt: keyframePrompt,
            steps: 4,
            outputFormat: 'webp',
            width: 1024,
            adminClient,
          });
          if (cfKf.ok && cfKf.buffer) {
            const kfCt = cfKf.contentType || 'image/webp';
            const kfExt = cfKf.extension || (kfCt === 'image/jpeg' ? 'jpg' : 'webp');
            if (adminClient) {
              const uploaded = await uploadMediaObject(adminClient, {
                bucket: 'public-assets',
                path: `studio/${authedUserId}/kf-${Date.now()}.${kfExt}`,
                body: cfKf.buffer,
                contentType: kfCt,
              });
              if (uploaded.ok && uploaded.publicUrl) keyframeUrl = uploaded.publicUrl;
            }
            if (!keyframeUrl) {
              keyframeUrl = `data:${kfCt};base64,${cfKf.buffer.toString('base64')}`;
            }
          }
        }

        if (!keyframeUrl) {
          keyframeUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
            keyframePrompt
          )}?width=1280&height=720&nologo=true&seed=${Date.now()}`;
        }

        let generatedScript = '';
        if (isCloudflareAiConfigured()) {
          const dirRes = await cfChatCompletion({
            systemPrompt:
              'You are an expert AI Film Director for HorPal AI Studio. Provide a concise Director Breakdown & Camera Motion Script based on the user prompt.',
            messages: [{ role: 'user', content: cleanPrompt }],
            maxTokens: 320,
            adminClient,
          });
          if (dirRes.ok && dirRes.content) {
            generatedScript = sanitizeWhiteLabelText(dirRes.content);
          }
        }

        const breakdownMsg = generatedScript
          ? `\n\n**Director Breakdown:**\n${generatedScript}`
          : '';

        return NextResponse.json({
          isText: false,
          id: `fallback-${Date.now()}`,
          type: 'video',
          instantUrl: keyframeUrl,
          message: `**4K Keyframe Visual Preview**\n\nHere is a high-resolution keyframe preview and production script for your prompt.${breakdownMsg}`,
        });
      }
    }

    const data = await response.json();
    return NextResponse.json({
      isText: false,
      id: data.id,
      type: isVideo ? 'video' : 'image',
      message: `Your project has been queued with Job ID: ${data.id}. Generating media...`,
    });
  } catch (error) {
    console.error('Error in horpal-ai generation:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
