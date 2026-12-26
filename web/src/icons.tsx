import type { ReactElement } from 'react';

function Icon({ d }: { d: string }): ReactElement {
  return <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

export const MicIcon = (): ReactElement => <Icon d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm-7 9a7 7 0 0 0 14 0M12 19v3" />;
export const SendIcon = (): ReactElement => <Icon d="M4 12 20 4l-6 16-3-7-7-1Z" />;
export const GearIcon = (): ReactElement => <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" />;
export const CommentIcon = (): ReactElement => <Icon d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM12 8v6M9 11h6" />;
export const PlanIcon = (): ReactElement => <Icon d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />;
export const PictureIcon = (): ReactElement => <Icon d="M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM4 16l4-4 4 4 3-3 5 5M13 9h2" />;
export const SidebarIcon = (): ReactElement => <Icon d="M4 5h16v14H4zM9 5v14" />;
export const CoffeeIcon = (): ReactElement => (
  <svg className="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2.5 2.5 0 0 1 0 5h-2" />
    <path className="steam" d="M6.5 3v3M10.5 3v3M14.5 3v3" />
  </svg>
);
