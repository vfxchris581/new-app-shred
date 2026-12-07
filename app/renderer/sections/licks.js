import { generatorPage } from '../genform.js';
export default (app) => generatorPage(app, {
  multi: false, workKey: 'licks', title: 'AI Lick Generator',
  intro: 'Original, playable shred licks from your key, scale, style, techniques and the exact strings you choose. Notes come from the theory engine; phrasing, tension and resolution come from the generator.',
});
