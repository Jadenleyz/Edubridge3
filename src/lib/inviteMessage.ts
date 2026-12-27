/**
 * Short WhatsApp invitation sent to parents. Leads with what the portal does for them,
 * then one link. Kept under ~450 characters so it reads fully in a group preview.
 */
export function buildParentInviteMessage(schoolName: string, inviteUrl: string): string {
  const name = schoolName.trim() || 'our school';
  return [
    `Dear Parent, ${name} now has a Parent Portal. 📲`,
    '',
    'In one minute you can:',
    '✅ See your child’s results and report cards',
    '✅ Pay school fees securely and get instant receipts',
    '✅ Track attendance and homework',
    '✅ Message the teacher or school office',
    '',
    `Join free here: ${inviteUrl}`,
  ].join('\n');
}

export function parentInviteWhatsAppHref(schoolName: string, inviteUrl: string): string {
  return `https://wa.me/?text=${encodeURIComponent(buildParentInviteMessage(schoolName, inviteUrl))}`;
}
