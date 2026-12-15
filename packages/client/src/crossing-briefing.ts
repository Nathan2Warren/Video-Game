/** Named links and lobby entry share the same opt-in. No socket or world is created behind this dialog. */
export function crossingBriefing(accept: () => void, back: () => void): void {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'crossing-title');
  dialog.innerHTML = `<style>
    .crossing-intro{box-sizing:border-box;background:#122528;color:#fff6dd;border:1px solid #69d9bc;
      border-top:6px solid #69d9bc;border-radius:6px;max-width:min(440px,94vw);padding:clamp(16px,4vw,30px);
      font:500 16px/1.45 system-ui,sans-serif;box-shadow:0 20px 60px #0007}
    .crossing-intro::backdrop{background:#07131be8}
    .crossing-intro small{color:#85efd2;font:bold 12px monospace;letter-spacing:.08em}
    .crossing-intro h1{margin:6px 0 16px;line-height:1.05;font-size:clamp(28px,7vw,42px)}
    .crossing-intro p{margin:12px 0}
    .crossing-intro strong{color:#ffc987}
    .crossing-intro form{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
    .crossing-intro button{font:700 15px system-ui;color:#fff6dd;background:none;border:1px solid #92abac;
      border-radius:4px;min-height:46px;padding:10px 16px;cursor:pointer}
    .crossing-intro button:first-child{background:#80e5be;color:#102728;flex:1}
    .crossing-intro button:focus-visible{outline:3px solid #ffd681;outline-offset:3px}
    </style><small>HARBOR KEY  /  SOLO + CO-OP</small>
    <h1 id="crossing-title">Last Crossing</h1>
    <p>Rescue the mechanic at Pelican Fuel for a van, or go on foot. Head <strong>south across the causeway</strong> while the fight is still on.</p>
    <p>Clear wave 5 for a <strong>10-second ferry window</strong>. Bring downed teammates inside. Everyone standing must confirm on foot or the whole squad stays for wave 6.</p>
    <p>Room results only. No leaderboard entries or account rewards.</p>
    <form method="dialog"><button value="play">Join Last Crossing</button><button value="back">Back</button></form>`;
  dialog.className = 'crossing-intro';
  dialog.onclose = () => {
    dialog.remove();
    if (dialog.returnValue === 'play') accept();
    else back();
  };
  document.body.append(dialog);
  dialog.showModal();
}
