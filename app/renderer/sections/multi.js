import { generatorPage } from '../genform.js';
export default (app) => generatorPage(app, {
  multi: true, workKey: 'multi', title: 'Multi-Scale Generator',
  intro: 'Combine two or more scales. Choose when to switch (every beat, every two beats, every bar, at phrase boundaries, random, or AI-selected). The AI picks the scale that fits each chord, builds tension mid-phrase and resolves to the home scale.',
});
