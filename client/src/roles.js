export const ROLES = {
  thief: { name: 'Thief', does: 'Moves through the museum in the dark.', knows: 'You see only two steps around you. Ask before you walk.' },
  navigator: { name: 'Navigator', does: 'Holds the floor plan.', knows: 'You see walls, doors and display cases, but no guards. Give directions.' },
  watcher: { name: 'Watcher', does: 'Watches the cameras.', knows: 'You see guards and where they look, but no walls. Call out danger.' },
  hacker: { name: 'Hacker', does: 'Has the codes and the shopping list.', knows: 'You know the door codes and which treasures are real. Read them out.' },
};
export const clock = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
