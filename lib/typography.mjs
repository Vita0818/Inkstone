import {need,parse,read} from './base.mjs';

// Units are fractions of the nominal writing height. The network determines
// character shape. These optical settings control size and whitespace only.
const defaults={
  origin: 0,
  digits: null,
  symbols: {'=':[.5,.3],'±':[.5,.6],'∓':[.5,.6],'×':[.45,.45],'+':[.5,.5],'≃':[.55,.35],'·':[.1,.1]},
  pi: [0,.7,.7,.65],
  greek: [.45,.6,.9,.85],
  functionGaps: {},
  bracketOffsets: {},
  // The last parameters of a Latin pair set the predicted-gap center,
  // influence, minimum, maximum and (when present) tracking multiplier.
  pairs: {
    hanEdge: [0.3, 0.3, 0.25, 0.25],
    comma: [0.2, 0.15, 0.15, 0.25, 0.05, 0.25, 0.5],
    decimal: [0.1, 0.15, 0.25, 0.05, 0.15, 0.5],
    pause: [0.5, 0.25],
    punctuation: [0.1, 0.15, 0.15, 0.3, 0.05, 0.2, 0.5],
    superscriptSpace: [0.35, 0.1],
    superscript: [0.05, 0.025, 0.1, 0.2, 0.01, 0.1, 0.5],
    primeBracket: [0.05, 0.15, 0.1, 0.01, 0.1, 0.5],
    primeLetter: [0.05, 0.1, 0.2, 0.02, 0.1, 0.75],
    doublePrime: [0.025, 0.1, 0.2, 0.01, 0.075, 0.5],
    bracketPair: [0.2, 0.15, 0.2, 0.25, 0.1, 0.3, 0.6],
    word: [0.6, 0.1],
    numbers: [0.1, 0.1, 0.4, 0.025, 0.15, 1],
    afterScript: [0.125, 0.15, 0.35, 0.05, 0.2, 0.75],
    mixed: [0.05, 0.1, 0.15, 0.01, 0.1, 1],
    alpha: [0.03, 0.06, 0.04, 0.075, 0.25, 0.01, 0.1],
    spacedBracket: [0.1, 0.15, 0.2, 0.05, 0.2, 0.75],
    afterBracket: [0.1, 0.15, 0.35, 0.05, 0.2, 0.75],
    functionCall: [0.075, 0.15, 0.2, 0.01, 0.1, 0.9],
    bracket: [0.075, 0.05, 0.025, 0.1, 0.2, 0.02, 0.15, 0.75],
    relation: [0.25, 0.15, 0.1, 0.2, 0.2, 0.025, 0.25, 0.15, 0.35, 0.1, 0.4, 0.75],
    arithmetic: [0.2, 0.15, 0.1, 0.025, 0.025, 0.15, 0.3, 0.075, 0.25, 0.7],
  }
};

export function parseTypography(custom={}) {
  const valid=(ok)=>need(ok,'BAD_TYPOGRAPHY','排版参数不符合格式。');
  const record=v=>v && typeof v==='object' && !Array.isArray(v);
  const number=v=>Number.isFinite(v) && Math.abs(v)<=4;
  const vector=(v,n)=>Array.isArray(v) && v.length===n && v.every(number);
  const known=(v,ref)=>record(v) && Object.keys(v).every(k=>Object.hasOwn(ref,k));
  valid(known(custom,defaults));
  const cfg={...defaults,...custom};
  valid(number(cfg.origin) && vector(cfg.pi,4) && vector(cfg.greek,4));
  valid(cfg.digits===null || (Array.isArray(cfg.digits) && cfg.digits.length===10
    && cfg.digits.every(row=>vector(row,4) && row[0]>0 && row[1]>0 && row[3]>0)));
  for(const k of ['functionGaps','bracketOffsets']){
    valid(record(cfg[k]) && Object.entries(cfg[k]).every(([c,x])=>[...c].length===1 && number(x)));
  }
  for(const k of ['symbols','pairs']){
    valid(known(cfg[k],defaults[k]));
    for(const [name,row] of Object.entries(cfg[k]))valid(vector(row,defaults[k][name].length));
    cfg[k]={...defaults[k],...cfg[k]};
  }
  return cfg;
}

const file=process.env.INKSTONE_TYPOGRAPHY;
export const typography=parseTypography(file ? parse(read(file,32768)) : {});
