export type PlatformName = 'youtube' | 'twitch';
export const PLATFORM: Record<PlatformName, string> = { youtube: 'YouTube', twitch: 'Twitch' };

/** The YouTube or Twitch logo in one color, taken from the text around it. The icon set doesn't carry brand logos. */
export function PlatformLogo({ platform }: { platform: PlatformName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">
      {platform === 'youtube'
        ? <path fillRule="evenodd" d="M5 4.5h14a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4v-7a4 4 0 0 1 4-4Zm4.8 4v7l6-3.5-6-3.5Z" />
        : <path fillRule="evenodd" d="M6 0 1.7 4.3v15.4h5.2V24l4.2-4.3h3.5l7.7-7.7V0H6Zm14.6 11.1-3.4 3.5h-3.5l-3 3v-3H6.9V1.7h13.7v9.4ZM11.6 4.7h1.7v5.2h-1.7V4.7Zm4.7 0H18v5.2h-1.7V4.7Z" />}
    </svg>
  );
}

/** Logo and name in the platform's own color, so YouTube and Twitch never look alike. */
export function PlatformBadge({ platform }: { platform: PlatformName }) {
  return <span className={`platform ${platform}`}><PlatformLogo platform={platform} /> {PLATFORM[platform]}</span>;
}
