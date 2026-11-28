export function escapeHtml(text){
  return String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

export function renderPage({title='a2p2a-agents API'}={}){
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <main>
    <h1>a2p2a-agents API</h1>
    <p>This is the local kernel API, not a chat interface. Build your own client using <code>docs/API.md</code> in the package.</p>
    <ul>
      <li><code>GET /</code> or <code>GET /index.html</code>: this page</li>
      <li><code>GET /state</code>: state snapshot</li>
      <li><code>GET /events</code>: Server-Sent Events</li>
      <li><code>POST /say</code>: submit a message</li>
      <li><code>POST /cancel</code>: cancel the current turn</li>
    </ul>
    <p>Send <code>Authorization: Bearer &lt;token&gt;</code> or use the startup URL's <code>?token=...</code> parameter.</p>
  </main>
</body>
</html>
`;
}
