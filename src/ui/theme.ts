// Shared look for every page: a knitted-sweater Christmas courtroom (brief §8).
// The knit band is plain CSS (no images, characters, logos or music).
// REAL / YOU SAID / IMAGINED differ by border, label style and type, not by colour,
// so they stay apart in black and white.

export const THEME_CSS = `
:root{--ink:#1d1d1f;--paper:#fffdf7;--red:#b3122e;--green:#1f6b3a;--muted:#55555a;--cream:#fff6e5}
*{box-sizing:border-box}
html,body{margin:0}
body{font:16px/1.45 Georgia,"Times New Roman",serif;color:var(--ink);background:var(--paper)}
.knit{height:22px;background:
  linear-gradient(135deg,transparent 0 50%,var(--paper) 50%) 0 0/12px 11px repeat-x,
  linear-gradient(225deg,transparent 0 50%,var(--paper) 50%) 0 0/12px 11px repeat-x,
  linear-gradient(var(--red),var(--red));border-bottom:4px solid var(--green)}
.knit.bottom{border-bottom:0;border-top:4px solid var(--green);transform:scaleY(-1)}
main{max-width:760px;margin:0 auto;padding:12px 16px 24px}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:.85em;color:var(--muted);margin:2px 0 8px}
.top b{color:var(--ink);font-size:1.15em;letter-spacing:.02em}
.notice{border:2px solid var(--red);color:var(--red);padding:6px 10px;margin:8px 0;font-size:.95em}
.tag{display:inline-block;font:bold 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;padding:3px 6px;margin-right:6px;vertical-align:1px}
.card{padding:8px 10px;margin:8px 0;background:#fff}
.card small{display:block;color:var(--muted);margin-top:2px}
/* REAL: solid border, solid black label, upright text */
.real{border:2px solid var(--ink)}
.real .tag{background:var(--ink);color:#fff}
/* YOU SAID: double border, outlined label, handwriting */
.said{border:4px double var(--ink);background:var(--cream)}
.said .tag{border:1.5px solid var(--ink)}
.hand{font-family:"Bradley Hand","Segoe Print","Comic Sans MS",cursive}
/* IMAGINED: dashed border, dashed label, italic text, hatched paper */
.dream{border:2px dashed var(--ink);font-style:italic;
  background:repeating-linear-gradient(135deg,#fff 0 7px,#ececf0 7px 8px)}
.dream .tag{border:1.5px dashed var(--ink);font-style:normal}
button,input,select,textarea{font:inherit}
button{background:var(--red);color:#fff;border:0;padding:8px 16px;border-radius:4px}
footer{margin:20px 0 0;color:var(--muted);font-size:.85em}
`;

export const KNIT_TOP = `<div class="knit" aria-hidden="true"></div>`;
export const KNIT_BOTTOM = `<div class="knit bottom" aria-hidden="true"></div>`;
