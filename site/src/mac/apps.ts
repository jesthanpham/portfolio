// The "apps" on this desktop: what the dock, the menu bar and Spotlight call each one.
// A window belongs to an app through its data-app attribute.
export interface App { id: string; name: string; icon: string; main: string; opens?: string }

/** `icon` is the file name in ./local (without .png or .svg); `main` is the window a dock click opens; `opens` says what that is, for screen readers ("Notes: About me"). */
export const APPS: App[] = [
  { id: 'finder', name: 'Finder', icon: 'finder', main: 'finder', opens: 'Projects' },
  { id: 'about', name: 'Notes', icon: 'notes', main: 'about', opens: 'About me' },
  { id: 'terminal', name: 'Terminal', icon: 'terminal', main: 'terminal' },
  { id: 'safari', name: 'Safari', icon: 'safari', main: 'safari', opens: 'Links' },
  { id: 'resume', name: 'Preview', icon: 'preview', main: 'resume', opens: 'Resume' },
  { id: 'music', name: 'Music', icon: 'music', main: 'music', opens: 'Listening to' },
  { id: 'hevy', name: 'Hevy', icon: 'hevy', main: 'hevy', opens: 'My split' },
  { id: 'contact', name: 'Mail', icon: 'mail', main: 'contact', opens: 'Contact' },
  { id: 'trash', name: 'Trash', icon: 'trash', main: 'trash' },
];
export const app = (id: string | undefined): App => APPS.find((a) => a.id === id) ?? APPS[0];
