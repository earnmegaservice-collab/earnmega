import { ImageResponse } from 'next/og';

export const runtime = 'nodejs';
export const alt = 'HorPal — Global Chat, Affiliate Marketing, HorPal AI & HorPal Services';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

const PILLARS = [
  'Global Chat',
  'Affiliate Marketing',
  'HorPal AI',
  'HorPal Services',
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#050507',
          backgroundImage:
            'radial-gradient(circle at 18% 18%, rgba(245, 196, 81, 0.22), transparent 44%), radial-gradient(circle at 84% 82%, rgba(16, 185, 129, 0.18), transparent 46%), linear-gradient(135deg, #050507 0%, #090b10 55%, #050507 100%)',
          padding: '64px 72px',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          color: '#FFFFFF',
          border: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #F5C451 0%, #D4A024 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#050507',
                fontSize: '26px',
                fontWeight: 800,
              }}
            >
              H
            </div>
            <span
              style={{
                fontSize: '22px',
                fontWeight: 700,
                letterSpacing: '0.18em',
                color: '#F5C451',
                textTransform: 'uppercase',
              }}
            >
              horpal.com
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '10px 20px',
              borderRadius: '999px',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              color: '#6EE7B7',
              fontSize: '18px',
              fontWeight: 600,
            }}
          >
            Four Independent Ecosystems
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '22px',
            maxWidth: '1020px',
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: '86px',
              fontWeight: 800,
              letterSpacing: '-0.04em',
              lineHeight: 1.0,
              color: '#FFFFFF',
            }}
          >
            HorPal
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: '30px',
              fontWeight: 500,
              lineHeight: 1.35,
              color: '#D4D4D8',
            }}
          >
            Global Chat • Affiliate Marketing • HorPal AI • HorPal Services
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '14px',
              marginTop: '10px',
            }}
          >
            {PILLARS.map((label) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '12px 22px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  color: '#F4F4F5',
                  fontSize: '20px',
                  fontWeight: 600,
                }}
              >
                {label}
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
            paddingTop: '24px',
            fontSize: '20px',
            color: '#A1A1AA',
          }}
        >
          <span style={{ display: 'flex' }}>
            Age-Separated Safe Spaces • Escrow-Protected Services • Official Platform
          </span>
          <span
            style={{
              display: 'flex',
              color: '#F5C451',
              fontWeight: 700,
            }}
          >
            https://www.horpal.com
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
