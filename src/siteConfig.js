// ============================================================
// Company-specific wording used by the help and onboarding text.
//
// These are today's Hub Office values. They are kept in one place so the
// next step (a settings.json in the SharePoint site, edited from the app)
// can replace them without touching the components that show them.
// ============================================================
export const SITE = {
  company: 'Hub Office',
  team: 'Scheduling Team',
  // Who makes job folders (the "SM" marks in the log book's folder column)
  folderOwner: { initials: 'SM', name: 'Stephanie MacFarland', short: 'Stephanie' },
  // Initials used in the log book's "Called in" column. Names are optional.
  pms: [
    { initials: 'D', name: '' },
    { initials: 'R', name: '' },
    { initials: 'G', name: '' },
    { initials: 'J', name: '' },
    { initials: 'JE', name: '' },
  ],
  overtime: { before: '6 AM', from: '2 PM' },
};

export function pmLabel(initials) {
  const k = String(initials || '').toUpperCase();
  const pm = SITE.pms.find(p => p.initials === k);
  return pm?.name ? `Called in by ${pm.name} (${k})` : `Called in by project manager “${k}”`;
}
