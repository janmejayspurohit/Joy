export type Note = { title: string; text: string };
export type Release = { version: string; notes: Note[] };

/** What is new in each version, newest first. Joy shows it after an update, and GitHub shows it with the release. */
export const RELEASES: Release[] = [
  { version: '0.2.28', notes: [
    { title: 'A clipboard beside the tiles', text: 'Switch it on in Settings, Appearance, This Mac. Click the numbers in the menu bar and swipe, or click a dot, for the last 50 things you copied, or 20, 100 or 250: search them, copy one again, or clear them all. Joy skips what password managers mark as secret, and forgets the list when it quits.' },
    { title: 'A heartbeat for every mood', text: 'In the tiles, a soft light runs along the green line, and the red one strikes like lightning.' },
    { title: 'You see where a pin goes', text: 'In previews and plans the cursor is the pin itself wherever a click drops one. Its dot marks the spot.' },
    { title: 'The eye closes before a restart', text: 'After an update it turns faster and faster in its place and closes its lids. Nothing grows over the window anymore.' },
  ] },
  { version: '0.2.27', notes: [
    { title: 'Tiles that turn red', text: 'CPU, RAM or GPU above 85% turns its whole tile red, and its name in the menu bar. The tiles are flatter, say how the Mac feels, and have a close button.' },
    { title: 'Joy opens with the Mac', text: 'Switch it on in Settings, Appearance, App, and Joy opens by itself after you log in.' },
    { title: 'Colors instead of bars', text: 'In the menu bar, the words CPU, RAM and GPU go from green over yellow and orange to red. Solid arrows show the network.' },
    { title: 'Your words stay readable', text: 'While you speak, the dark background and the sound bars stay when the menu bar numbers or another app come to the front.' },
    { title: 'Comment boxes hold still', text: 'The line “Starting the microphone…” is gone, so the box no longer jumps when you start to speak. Long text wraps beside the buttons and no longer runs behind them.' },
    { title: 'What’s new keeps its size', text: 'This card no longer grows with the number of notes. The list scrolls inside it.' },
  ] },
  { version: '0.2.26', notes: [
    { title: 'Easy on the battery', text: 'Joy keeps the Mac awake while a terminal prints, and lets go 10 minutes after the last output on battery, or 30 minutes plugged in. Out of sight, it also stops looking up the weather and saving the layout.' },
    { title: 'Closed means closed', text: 'When you close Joy, programs that were started inside it and would keep running are ended within a few seconds, so its dot leaves the Dock.' },
    { title: 'The coffee cup only keeps the Mac awake', text: 'It no longer presses keys.' },
    { title: 'One permission instead of five', text: 'Joy needs only the microphone. You can switch off Accessibility, Automation, Input Monitoring and Location for Joy in System Settings.' },
    { title: 'Talk from any app with ⌃⌥Space', text: 'Press it to start and again to stop. In Joy, Space twice works as before.' },
    { title: 'Your city for the sky', text: 'Joy takes it from your time zone. Choose another one in Settings, Appearance, Sidebar.' },
    { title: 'A sidebar that hides itself', text: 'Switch it on in Settings, Appearance, Sidebar. Move the cursor to the right edge and it glides back in. An orange dot there says that a preview waits.' },
    { title: 'The Mac’s numbers in the menu bar', text: 'CPU, RAM, GPU and network. Click them for the moving graphs. The graphs above the terminal are now off, which gives it more room. Settings, Appearance, This Mac has the switches.' },
    { title: 'A card when the Mac struggles', text: 'When memory is nearly full or the CPU has been flat out for a minute, Joy says so and names the app that uses the most. The card stays until you dismiss it.' },
    { title: 'A clearer selection', text: 'Selected text in the terminal is see-through with a thin line in your accent around it, so orange no longer turns brown. Color schemes keep their own selection.' },
    { title: 'Voice bars that glide', text: 'They slide up and down instead of jumping, and a soft voice now shows lower than a loud one.' },
  ] },
  { version: '0.2.25', notes: [
    { title: 'Your half-typed message stays yours', text: 'When a preview answer is sent while you type in the chat, your words are put aside and come back right after it. Half a command, like /mod, comes back with Ctrl+S.' },
  ] },
  { version: '0.2.24', notes: [
    { title: 'Enter sends your comments', text: 'After a comment on a preview or a plan, the cursor goes back to the answer below, so the next Enter sends everything.' },
    { title: 'Calmer lines around the eye', text: 'The lines that circle the eye and the blue ball are fewer and thicker, and no longer break into dots when they are small.' },
    { title: 'Clouds that drift', text: 'The clouds in the sidebar cross the sky about four times faster while a terminal prints.' },
  ] },
  { version: '0.2.23', notes: [
    { title: 'The eye slows into the black', text: 'Before a restart it grows gently out of its spin, slows down all the way, and you sink into the black of its middle.' },
  ] },
  { version: '0.2.22', notes: [
    { title: 'The sky fades into the terminal', text: 'The hard line between the terminal and the sidebar is gone.' },
    { title: 'A bright sky for light themes', text: 'Pale blue by day, pink at sunrise and sunset, lavender at night, with a white house on green hills.' },
  ] },
  { version: '0.2.21', notes: [
    { title: 'The house stands above the cup', text: 'The little house in your sky is taller, sits higher on its hill, and has four windows that light up at night.' },
    { title: 'New weather logos that move', text: 'A glass moon, two clouds, a darker rain cloud, a new storm and new wind. They move together with the sky and the orb, and rest when they do.' },
    { title: 'A switch for the sky', text: 'Settings, Appearance, Sidebar: turn the sky off for a plain strip and a still weather logo.' },
    { title: 'Panes fit before you let go', text: 'Drag a pane onto another and both take their new width on the way, with their text. They change places only after about twice the distance.' },
    { title: 'A calmer look', text: 'The glow behind the weather logo is gone, and the checkboxes of a preview show only the name of the file.' },
  ] },
  { version: '0.2.20', notes: [
    { title: 'Your sky in the sidebar', text: 'From the weather icon down to the orb you see the sky outside: sunrise and sunset at the real time, stars at night, and clouds, rain or snow when they are there.' },
    { title: 'It moves with your work', text: 'Like the orb, the sky moves while a terminal prints and rests when nothing happens, so it hardly uses the processor.' },
  ] },
  { version: '0.2.19', notes: [
    { title: 'The eye spins into the zoom', text: 'Before a restart it turns fast until the very end, without the short pause.' },
    { title: 'Already up to date', text: 'When there is nothing newer, the button in Settings turns green with a tick instead of flashing back.' },
    { title: 'Even calmer voice bars', text: 'They move 20 times a second.' },
    { title: 'Themes you can see', text: 'Each theme is a small Joy window in its real colors, and there are two new accents: neon orange and neon red.' },
    { title: 'Click outside to close', text: 'What’s new closes with a click next to it.' },
  ] },
  { version: '0.2.18', notes: [
    { title: 'Calmer voice bars', text: 'They move half as fast, 25 times a second, and still reach the top blue.' },
  ] },
  { version: '0.2.17', notes: [
    { title: 'Joy comes back as you left it', text: 'In full screen or as a window, after an update, a restart, or quitting and opening it again.' },
    { title: 'No empty screen', text: 'If you are in another space during an update, the old Joy closes at once and the new one opens when it is ready.' },
  ] },
  { version: '0.2.16', notes: [
    { title: 'Voice bars that keep up', text: 'They follow your voice 50 times a second instead of 10, and use less of the processor than before.' },
    { title: 'Full height, near or far', text: 'The bars adjust to how loud you are, so normal speech reaches the top blue.' },
  ] },
  { version: '0.2.15', notes: [
    { title: 'Panes glide into place', text: 'Drag a pane by its small dash: the others slide out of the way, and a night sky shows where it will land.' },
    { title: 'The dash hides itself', text: 'It comes back when the pointer is near it or on a line between two panes.' },
    { title: 'Drop a picture anywhere', text: 'While you drag a picture over a preview, the answer box lights up. Let go anywhere and it is attached.' },
  ] },
  { version: '0.2.14', notes: [
    { title: 'Claude hears you at once', text: 'Your answer to a preview arrives while Claude is still working. It waits only while Claude asks you something.' },
    { title: 'Drop a picture, keep talking', text: 'After you add or remove a picture, the cursor is back in your answer, so a double space works right away.' },
    { title: 'A smaller gap on the right', text: 'The scrollbar sits inside the strip beside the text. In many window sizes one more character fits on each line.' },
  ] },
  { version: '0.2.13', notes: [
    { title: 'Paste as much as you like', text: 'A very large text arrives whole, also over SSH. Joy refuses only what is over 4 MB.' },
    { title: 'Errors glitch in and out', text: 'A bright red banner tears in like a broken signal and leaves by itself after 10 seconds. The pointer on it keeps it open.' },
    { title: 'One look for every spoken box', text: 'The buttons sit at the top right, the newest words stay in view, and the paperclip adds pictures to your answer.' },
    { title: 'Previews at a glance', text: 'The list shows a small picture and the title of each page, six in a row, sorted by pane. The page stays sharp while you speak.' },
    { title: 'A calmer window', text: 'The sidebar shows only its icons, and the light behind your dictation follows its card in any size.' },
  ] },
  { version: '0.2.12', notes: [
    { title: 'The Rasengan bursts', text: 'Before the restart it breaks into blue sparks, so no white light fills the window.' },
    { title: 'Submit closes it all', text: 'Your answer takes you straight back to the terminal. The red button still goes back to the previews.' },
  ] },
  { version: '0.2.11', notes: [
    { title: 'The big finish is back', text: 'When an update you asked for is ready, your symbol grows over the whole window and Joy restarts.' },
  ] },
  { version: '0.2.10', notes: [
    { title: 'A cleaner Sharingan', text: 'The white dot on its red ring is gone, in the small pill and while an update downloads.' },
  ] },
  { version: '0.2.9', notes: [
    { title: 'A finer pin', text: 'A glowing dot marks the exact spot of a comment, and a thin line leads to its number.' },
    { title: 'Close a comment', text: 'Every comment box has a red button. What you typed is kept. A bin deletes a comment.' },
  ] },
  { version: '0.2.8', notes: [
    { title: 'Previews end with their chat', text: 'When a chat ends, the drawings it sent to this Mac are deleted too. Older previews show their day.' },
  ] },
  { version: '0.2.7', notes: [
    { title: 'Wider terminals', text: 'Every pane uses the empty strip beside the divider, so a line holds a character or two more.' },
  ] },
  { version: '0.2.6', notes: [
    { title: 'Word by word in any shell', text: '⌥← ⌥→ and ⌥⌫ stop at every word, and ⌘⌫ clears only what is before the cursor, over SSH too.' },
    { title: 'Updates, out of your way', text: 'An orange 1 on the gear says one is ready, and a small pill tells you what is new.' },
  ] },
  { version: '0.2.5', notes: [
    { title: 'Select from the first letter', text: 'The divider between panes takes the mouse only when you are on it.' },
  ] },
  { version: '0.2.4', notes: [
    { title: 'New Settings', text: 'Clean rows, icons on the left and the red button to close.' },
    { title: 'Updates stay in Settings', text: 'Your symbol fills up on the Updates page. Close Settings, and a ring around the gear shows how far it is.' },
    { title: 'Neon orange', text: 'The previews arrow, now smaller, the upload graph and the upload arrow glow in one colour.' },
  ] },
  { version: '0.2.3', notes: [
    { title: 'A light on Done', text: 'The button that closes this page is black now, with a light running around it.' },
  ] },
  { version: '0.2.2', notes: [
    { title: 'Updates worth watching', text: 'The Sharingan or the Rasengan, whichever is your app icon.' },
    { title: 'Three quick spaces, fixed', text: 'Dictation keeps listening and no longer hangs.' },
    { title: 'No GitHub key', text: 'Joy updates without asking you for one.' },
    { title: 'Back to your previews', text: 'Close a preview you opened from the list, and the list is there again.' },
    { title: 'An orange arrow', text: 'It rises from the previews button while your answer is on its way.' },
    { title: 'Only the narrow sidebar', text: 'The wide one and its button are gone, so your terminals keep the room.' },
  ] },
  { version: '0.2.1', notes: [
    { title: 'Clear it all', text: 'Hold ⌘⌫ to keep clearing lines, or press ⌘⇧⌫ to clear everything you typed.' },
    { title: 'Show Claude a picture', text: 'Files and pictures you drop or paste reach the Studio too.' },
  ] },
  { version: '0.2.0', notes: [
    { title: 'Joy updates itself', text: 'New versions download and install on their own.' },
    { title: 'At home over SSH', text: 'Previews and copying work in a terminal connected to the Studio.' },
  ] },
];

export function isNewer(next: string, current: string): boolean {
  const [a, b] = [next, current].map((version) => version.split('.').map(Number));
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && a[at] > b[at];
}

/** Every release after the one last seen, up to this one. A Joy that has not kept track yet gets only this one. */
export function unseenReleases(version: string, seen: string | null): Release[] {
  return RELEASES.filter((release) => (seen ? isNewer(release.version, seen) && !isNewer(release.version, version) : release.version === version));
}
