// HorPal Service Worker — Outside-the-App Push & Snapchat-Style Call Ringing Engine
// IMPORTANT: Intentionally registers NO `fetch` event listener so /auth/*, /api/*,
// navigation redirects, and Next.js App Router RSC/Flight requests are NEVER intercepted or cached.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function buildCallNotification(data) {
  const callId = String(data.callId || data.call_id || data.id || '');
  const roomName = String(data.roomName || data.room_name || data.roomId || data.room_id || '');
  const callerName = String(data.callerName || data.caller_name || 'HorPal Caller');
  const callerAvatar = String(data.callerAvatar || data.caller_avatar || '/icon-192x192.png');
  const callTypeRaw = String(data.callType || data.call_type || 'video').toLowerCase();
  const isVoice = callTypeRaw === 'voice' || callTypeRaw === 'audio';
  const isGroup = Boolean(data.isGroup || data.is_group);
  const tag = callId ? `horpal-call-${callId}` : 'horpal-call-active';
  const targetUrl =
    data.url ||
    (callId
      ? `/chat?incomingCall=${encodeURIComponent(callId)}&autoAnswer=1&roomId=${encodeURIComponent(roomName)}&callType=${encodeURIComponent(isVoice ? 'voice' : 'video')}`
      : '/chat');

  return {
    title: data.title || `Incoming ${isVoice ? 'Voice' : 'Video'} Call`,
    options: {
      body: data.body || `${callerName} is calling you on HorPal`,
      icon: callerAvatar || '/icon-192x192.png',
      badge: '/icon-192x192.png',
      tag,
      renotify: true,
      requireInteraction: true,
      silent: false,
      vibrate: [1000, 400, 1000, 400, 1000, 400, 1000],
      actions: [
        { action: 'answer', title: '📞 Answer' },
        { action: 'decline', title: '✕ Decline' },
      ],
      data: {
        type: 'call',
        callId,
        roomId: roomName,
        roomName,
        callerId: String(data.callerId || data.caller_id || ''),
        callerName,
        callerAvatar,
        callerCountry: String(data.callerCountry || data.caller_country || ''),
        callerFlag: String(data.callerFlag || data.caller_flag || ''),
        callType: isVoice ? 'voice' : 'video',
        isGroup,
        groupId: String(data.groupId || data.group_id || ''),
        groupName: String(data.groupName || data.group_name || ''),
        url: targetUrl,
      },
    },
  };
}

function broadcastToOpenTabs(message) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        try {
          client.postMessage(message);
        } catch (_err) {}
      }
      return clientList;
    });
}

function normalizeIncomingPayload(raw) {
  const merged = raw && raw.data && typeof raw.data === 'object' ? { ...raw.data, ...raw } : raw || {};
  const t = String(merged.type || merged.data?.type || '').toLowerCase();

  if (t === 'call' || t === 'incoming_call') return { kind: 'call', payload: merged };
  if (t === 'call_ended' || t === 'call_missed' || t === 'call_cancelled') {
    return { kind: 'call_ended', payload: merged };
  }
  if (t === 'gift' || t === 'chat_gift' || t === 'live_gift') {
    return { kind: 'gift', payload: merged };
  }
  if (t === 'live' || t === 'live_started') return { kind: 'live', payload: merged };
  if (t === 'status' || t === 'status_posted') return { kind: 'status', payload: merged };
  if (t === 'match' || t === 'love_accepted' || t === 'love_request') {
    return { kind: 'match', payload: merged };
  }
  return { kind: 'message', payload: merged };
}

function showTypedNotification(rawPayload) {
  const { kind, payload } = normalizeIncomingPayload(rawPayload);

  if (kind === 'call') {
    const { title, options } = buildCallNotification(payload);
    return Promise.all([
      self.registration.showNotification(title, options),
      broadcastToOpenTabs({
        type: 'INCOMING_CALL_RING',
        payload: options.data,
      }),
      broadcastToOpenTabs({
        type: 'HORPAL_INCOMING_CALL',
        payload: options.data,
      }),
    ]);
  }

  if (kind === 'call_ended') {
    const callId = String(payload.callId || payload.call_id || '');
    const tag = callId ? `horpal-call-${callId}` : 'horpal-call-active';
    const callerName = String(payload.callerName || payload.caller_name || 'Someone');
    const reason = String(payload.reason || payload.status || 'missed').toLowerCase();

    return self.registration.getNotifications({ tag }).then((activeList) => {
      activeList.forEach((n) => n.close());
      if (callId) {
        broadcastToOpenTabs({
          type: 'HORPAL_CALL_ENDED',
          payload: { callId, reason },
        });
      }

      if (reason === 'answered' || reason === 'accepted' || reason === 'declined' || reason === 'ended' || reason === 'cancelled') {
        return;
      }

      return self.registration.showNotification(
        payload.title || `Missed call from ${callerName}`,
        {
          body: payload.body || 'Tap to view the conversation and call back.',
          icon: payload.callerAvatar || payload.icon || '/icon-192x192.png',
          badge: '/icon-192x192.png',
          tag: callId ? `horpal-missed-${callId}` : `horpal-missed-${Date.now()}`,
          renotify: false,
          requireInteraction: false,
          vibrate: [200, 100, 200],
          data: {
            type: 'call_missed',
            callId,
            url: payload.url || payload.actionUrl || '/?tab=chats',
          },
        }
      );
    });
  }

  if (kind === 'gift') {
    const actorName = payload.senderName || payload.actorName || payload.name || 'Someone';
    const giftName = payload.giftName || 'a gift';
    const title = payload.title || `🎁 ${actorName} sent you ${giftName}!`;
    const body = payload.body || 'Open HorPal to celebrate and view your gift.';
    const url = payload.url || payload.actionUrl || payload.data?.url || '/?tab=chats';

    return Promise.all([
      self.registration.showNotification(title, {
        body,
        icon: payload.icon || payload.senderAvatar || '/icon-192x192.png',
        badge: '/icon-192x192.png',
        tag: payload.tag || `horpal-gift-${Date.now()}`,
        renotify: true,
        requireInteraction: false,
        vibrate: [150, 80, 300],
        data: {
          type: 'gift',
          url,
          ...(payload.data || {}),
        },
      }),
      broadcastToOpenTabs({ type: 'HORPAL_PUSH_EVENT', kind: 'gift', payload }),
    ]);
  }

  if (kind === 'live') {
    const hostName = payload.hostName || payload.actorName || payload.name || 'A friend';
    const title = payload.title || `🔴 ${hostName} is LIVE on HorPal!`;
    const body = payload.body || 'Tap to join the live stream right now.';
    const streamId = String(payload.streamId || payload.data?.streamId || '');
    const url =
      payload.url ||
      payload.actionUrl ||
      payload.data?.url ||
      (streamId ? `/?tab=live&streamId=${encodeURIComponent(streamId)}` : '/?tab=live');

    return self.registration.showNotification(title, {
      body,
      icon: payload.icon || payload.hostAvatar || '/icon-192x192.png',
      badge: '/icon-192x192.png',
      tag: payload.tag || `horpal-live-${streamId || Date.now()}`,
      renotify: true,
      requireInteraction: false,
      vibrate: [220, 100, 260],
      data: {
        type: 'live',
        streamId,
        url,
        ...(payload.data || {}),
      },
    });
  }

  if (kind === 'status') {
    const authorName = payload.authorName || payload.actorName || payload.name || 'A friend';
    const title = payload.title || `✨ ${authorName} posted a new status`;
    const body = payload.body || 'Tap to view before it expires.';
    const url = payload.url || payload.actionUrl || payload.data?.url || '/?tab=status';

    return self.registration.showNotification(title, {
      body,
      icon: payload.icon || payload.authorAvatar || '/icon-192x192.png',
      badge: '/icon-192x192.png',
      tag: payload.tag || `horpal-status-${Date.now()}`,
      renotify: true,
      vibrate: [140, 70, 140],
      data: {
        type: 'status',
        url,
        ...(payload.data || {}),
      },
    });
  }

  const title = payload.title || 'HorPal';
  const body = payload.body || 'You have a new update on HorPal.';
  const url = payload.url || payload.actionUrl || payload.data?.url || '/?tab=chats';

  return self.registration.showNotification(title, {
    body,
    icon: payload.icon || '/icon-192x192.png',
    badge: '/icon-192x192.png',
    tag: payload.tag || `horpal-${kind}-${Date.now()}`,
    renotify: true,
    vibrate: [180, 90, 180],
    data: {
      type: kind,
      url,
      ...(payload.data || {}),
    },
  });
}

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (
    event.data.type === 'INCOMING_CALL' ||
    event.data.type === 'SHOW_CALL_NOTIFICATION' ||
    event.data.type === 'call'
  ) {
    const callData = event.data.payload || event.data.data || event.data;
    event.waitUntil(showTypedNotification({ ...callData, type: 'call' }));
    return;
  }

  if (event.data.type === 'CLOSE_CALL_NOTIFICATION' || event.data.type === 'call_ended') {
    const callData = event.data.payload || event.data.data || event.data;
    const callId = String(callData.callId || callData.call_id || '');
    event.waitUntil(
      Promise.all([
        self.registration
          .getNotifications(callId ? { tag: `horpal-call-${callId}` } : { tag: 'incoming-call' })
          .then((list) => list.forEach((n) => n.close())),
        callId
          ? self.registration.getNotifications({ tag: 'incoming-call' }).then((list) => list.forEach((n) => n.close()))
          : Promise.resolve(),
      ])
    );
    return;
  }

  if (event.data.type === 'SHOW_NOTIFICATION') {
    const payload = event.data.payload || {};
    event.waitUntil(showTypedNotification(payload));
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let parsed = null;
  try {
    parsed = event.data.json();
  } catch (_e) {
    try {
      const text = event.data.text();
      parsed = { type: 'message', title: 'HorPal', body: text || 'New alert' };
    } catch (_err) {
      return;
    }
  }

  if (!parsed) return;
  event.waitUntil(showTypedNotification(parsed));
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    broadcastToOpenTabs({
      type: 'HORPAL_PUSH_SUBSCRIPTION_CHANGED',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const notifData = event.notification.data || {};
  const action = event.action;
  const isCall =
    notifData.type === 'call' ||
    notifData.type === 'INCOMING_CALL' ||
    String(event.notification.tag || '').startsWith('horpal-call-');

  if (isCall) {
    const callId = notifData.callId || '';
    if (action === 'decline') {
      const declineWork = Promise.allSettled([
        callId
          ? fetch('/api/pillar1/calls/decline', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ callId }),
            }).catch(() =>
              fetch('/api/calls/respond', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ callId, action: 'decline' }),
              })
            )
          : Promise.resolve(),
        broadcastToOpenTabs({
          type: 'DECLINE_CALL_FROM_OS',
          data: notifData,
        }),
      ]);
      event.waitUntil(declineWork);
      return;
    }

    const baseUrl =
      notifData.url ||
      (callId
        ? `/chat?incomingCall=${encodeURIComponent(callId)}&autoAnswer=1`
        : '/chat');
    const answerUrl =
      baseUrl.includes('autoAnswer=1') || baseUrl.includes('action=answer')
        ? baseUrl
        : `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}autoAnswer=1`;

    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          if (clientList && clientList.length > 0) {
            const targetClient = clientList.find((c) => c.focused) || clientList[0];
            for (const client of clientList) {
              try {
                client.postMessage({
                  type: 'ACCEPT_CALL_FROM_OS',
                  data: { ...notifData, autoAnswer: true, action: 'answer' },
                });
              } catch (_err) {}
            }
            if ('focus' in targetClient) return targetClient.focus();
            return;
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(answerUrl);
          }
        })
    );
    return;
  }

  const targetUrl = notifData.url || '/?tab=chats';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        if (clientList && clientList.length > 0) {
          const targetClient = clientList.find((c) => c.focused) || clientList[0];
          try {
            targetClient.postMessage({ type: 'HORPAL_NAVIGATE', url: targetUrl, data: notifData });
          } catch (_err) {}
          if ('focus' in targetClient) {
            if ('navigate' in targetClient && targetUrl.startsWith('/')) {
              targetClient.navigate(targetUrl).catch(() => {});
            }
            return targetClient.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
