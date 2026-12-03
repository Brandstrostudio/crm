// The Discovery Call Guide, as data. 'must' questions are asked every time; 'if' only when time allows; 'pkg' only for the Brand Identity Package.
export const SECTIONS = [
  { key: 'business', title: 'Business and story', brief: 'Business', mins: 8, qs: [
    { id: 'b1', t: 'In one sentence, what does your business do, and for whom?', k: 'must', use: 'Core positioning line.' },
    { id: 'b2', t: 'Why did you start it? What is the story behind it?', k: 'must', use: 'Raw material for the concept: origin, family, place, craft.' },
    { id: 'b3', t: 'What do you do better than others around you?', k: 'must', use: 'The differentiator the brand should show.' },
    { id: 'b4', t: 'Is the business name final?', k: 'must', use: 'If not final, naming is a separate service (Brand name selection) and the logo waits for the name.' },
    { id: 'b5', t: 'Has the name been checked or registered as a trademark?', k: 'if', use: 'We do not give legal clearance. Advise the client to check before printing anything.' },
    { id: 'b6', t: 'Where do you want the business in 3 years: one outlet, many outlets, franchise, online, export?', k: 'if', use: 'Decides how flexible the identity must be.' },
    { id: 'b7', t: 'How long has it run, and what is the current scale?', k: 'if', use: 'Record as client-stated unless we can verify it.' }] },
  { key: 'customers', title: 'Customers', brief: 'Customers', mins: 7, qs: [
    { id: 'c1', t: 'Who is your ideal customer? Age, area, income level, and which language they use (Tamil, English, both).', k: 'must', use: 'Audience profile. Decides tone, language mix and visual level.' },
    { id: 'c2', t: 'Where will customers first meet the brand: shop board, packet, Instagram, bill, vehicle?', k: 'must', use: 'Decides where the logo must work hardest.' },
    { id: 'c3', t: 'Why do customers choose you instead of someone else?', k: 'must', use: "Real value proposition, in the customer's words." },
    { id: 'c4', t: 'What do customers complain about, or ask you for most?', k: 'if', use: 'Hidden insight and trust issues the brand can address.' },
    { id: 'c5', t: 'Who do you not want as a customer?', k: 'if', use: 'Sets the boundary of the positioning.' }] },
  { key: 'competitors', title: 'Competitors and market', brief: 'Competitors', mins: 6, qs: [
    { id: 'm1', t: 'Name 3 competitors near you, and 1 brand you admire (any industry).', k: 'must', use: 'Competitor set for research. The admired brand shows aspiration.' },
    { id: 'm2', t: 'What do those competitors do well, and what do you not want to look like?', k: 'must', use: 'Defines the visual territory to stay away from.' },
    { id: 'm3', t: 'What makes you different that they cannot easily copy?', k: 'if', use: 'Differentiator to test in research.' },
    { id: 'm4', t: 'Is your pricing premium, mid-range or value?', k: 'if', use: 'Positioning level.' }] },
  { key: 'personality', title: 'Personality and reactions', brief: 'Personality', mins: 8, qs: [
    { id: 'p1', t: 'Three words you want customers to feel.', k: 'must', use: 'Personality guardrails for every concept.' },
    { id: 'p2', t: 'Three words you never want associated with the brand.', k: 'must', use: 'Personality guardrails for every concept.' },
    { id: 'REACT', t: 'Reaction exercise: show 6 to 8 reference logos. For each, the client says like, neutral or dislike, and one sentence why.', k: 'must', react: true, use: 'Reads taste from reactions. The reasons matter more than the ticks.' },
    { id: 'p3', t: 'Any colours that must be used or avoided (cultural, religious, existing signage, competitor colours)?', k: 'must', use: 'Hard constraints for colour development.' },
    { id: 'p4', t: 'Do you have an existing logo? If yes, what is not working, and what should be kept?', k: 'must', use: 'Tells us whether this is a fresh design or a rebuild.' },
    { id: 'p5', t: 'Should the brand feel modern, traditional, or a blend? Should Tamil and English both appear?', k: 'if', use: 'Heritage and language balance.' }] },
  { key: 'practical', title: 'Practical needs', brief: 'Practical', mins: 4, qs: [
    { id: 'x1', t: 'Where will the logo be used first: signboard, packaging, social media, uniform, vehicle, printed menu?', k: 'must', use: 'Legibility and format needs from the start.' },
    { id: 'x2', t: 'Is there a launch date, event or deadline that depends on this?', k: 'must', use: 'Checks the 7 and 12 day plan against the real date.' },
    { id: 'x3', t: 'Who approves the final design? Is it only you?', k: 'must', decision: true, use: 'Confirms the single decision-maker.' },
    { id: 'x4', t: 'Which other items do you need soon: visiting card, T-shirt, menu, packaging?', k: 'if', use: 'Possible next service. Do not quote on the call.' }] },
  { key: 'package', title: 'Extra questions for the Brand Identity Package', brief: 'Brand system', mins: 0, pkg: true, qs: [
    { id: 'k1', t: 'What is the product range, and which products matter most?', k: 'pkg', use: 'Shapes the brand system and applications.' },
    { id: 'k2', t: 'Where is it sold: retail shops, online, wholesale, export?', k: 'pkg', use: 'Decides the social kit, packaging and stationery priority.' },
    { id: 'k3', t: 'Will the brand grow into more products or sub-brands?', k: 'pkg', use: 'Decides how flexible the brand pattern and guidelines must be.' }] }
];

export const isPackage = service => /brand\s*identity|identity\s*package/i.test(service || '');
// Edited question lists are stored as versions (discovery_templates). A call keeps the version it started with;
// calls from before editing existed (version null) use the built-in guide above.
let TPL = {}, LATEST = null;
export function setTemplates(rows) { TPL = {}; (rows || []).forEach(r => { TPL[r.version] = r.sections; }); LATEST = rows && rows.length ? Math.max(...rows.map(r => r.version)) : null; }
export const latestVersion = () => LATEST;
export const sectionsOf = v => (v != null && TPL[v] ? TPL[v] : SECTIONS);
export const sectionsFor = (service, v) => sectionsOf(v).filter(s => !s.pkg || isPackage(service)).map(s => ({ ...s, qs: (s.qs || []).filter(q => !q.off) }));
export const OPEN_TAG = '[CLIENT INPUT REQUIRED]';

// An answer is { a: 'text', c: 'stated' | 'unknown' | '' } (stated = a claim we cannot verify)
export const answered = x => !!x && (x.c === 'unknown' || (x.a || '').trim().length > 0);
export function progress(service, answers, reactions, v) {
  const must = sectionsFor(service, v).flatMap(s => s.qs).filter(q => q.k === 'must');
  const done = must.filter(q => q.react ? (reactions || []).filter(r => r.r).length >= 3 : answered(answers[q.id])).length;
  return { done, total: must.length };
}
export function openPoints(service, answers, reactions, v) {
  return sectionsFor(service, v).flatMap(s => s.qs).filter(q => (q.k === 'must' || q.k === 'pkg') && (q.react ? (reactions || []).filter(r => r.r).length < 3 : !(answers[q.id] && (answers[q.id].a || '').trim()))).map(q => q.t);
}
export const REACT_LABEL = { like: 'Like', neutral: 'Neutral', dislike: 'Dislike' };

export const STATUS_LABEL = { draft: 'Call in progress', ended: 'Ready to send', sent: 'Sent. Waiting for the client', confirmed: 'Confirmed by the client' };
