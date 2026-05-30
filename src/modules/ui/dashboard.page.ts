export function renderDashboardPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="application-name" content="LLM Gateway Office Console" />
    <title>LLM Gateway Control Plane</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #edf2ef;
        --surface: #fbfcf8;
        --surface-2: #f4f7f2;
        --ink: #111614;
        --soft-ink: #55615b;
        --faint: #78847d;
        --line: #c5d0c8;
        --line-strong: #9dad9f;
        --coal: #202522;
        --coal-2: #2d332f;
        --mint: #2f7c62;
        --mint-soft: #dceddf;
        --coral: #c95843;
        --coral-soft: #f5ddd8;
        --gold: #b8861f;
        --gold-soft: #f5e8bf;
        --cyan: #287c8b;
        --cyan-soft: #d8edf0;
        --violet: #6658a6;
        --violet-soft: #e5e1f4;
        --shadow: 0 18px 45px rgba(24, 34, 29, 0.12);
        --radius: 6px;
        font-family: Bahnschrift, "Aptos", "Segoe UI", sans-serif;
      }

      * {
        box-sizing: border-box;
      }

      html {
        min-height: 100%;
        background:
          linear-gradient(rgba(32, 37, 34, 0.045) 1px, transparent 1px),
          linear-gradient(90deg, rgba(32, 37, 34, 0.045) 1px, transparent 1px),
          linear-gradient(135deg, rgba(47, 124, 98, 0.08), transparent 38%, rgba(201, 88, 67, 0.07) 72%, transparent),
          var(--bg);
        background-size: 24px 24px, 24px 24px, auto, auto;
      }

      body {
        min-height: 100vh;
        margin: 0;
        color: var(--ink);
      }

      button,
      input,
      select,
      textarea {
        font: inherit;
      }

      button {
        border: 1px solid var(--coal);
        border-radius: var(--radius);
        min-height: 36px;
        padding: 8px 12px;
        background: var(--coal);
        color: #fff;
        cursor: pointer;
        transition: transform 140ms ease, border-color 140ms ease, background 140ms ease;
      }

      button:hover {
        transform: translateY(-1px);
      }

      button:disabled {
        cursor: not-allowed;
        opacity: 0.55;
        transform: none;
      }

      button.secondary {
        background: var(--surface);
        color: var(--coal);
        border-color: var(--line-strong);
      }

      button.danger {
        background: var(--coral);
        border-color: var(--coral);
      }

      input,
      select,
      textarea {
        width: 100%;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        background: #fff;
        color: var(--ink);
        padding: 9px 10px;
        outline: none;
      }

      input:disabled,
      select:disabled,
      textarea:disabled {
        background: var(--surface-2);
        color: var(--faint);
        cursor: not-allowed;
      }

      input:focus,
      select:focus,
      textarea:focus {
        border-color: var(--mint);
        box-shadow: 0 0 0 3px rgba(47, 124, 98, 0.14);
      }

      textarea {
        min-height: 130px;
        resize: vertical;
        font-family: "Cascadia Mono", Consolas, monospace;
        font-size: 13px;
        line-height: 1.5;
      }

      label {
        display: grid;
        gap: 6px;
        color: var(--soft-ink);
        font-size: 13px;
      }

      .shell {
        display: grid;
        grid-template-columns: 236px minmax(0, 1fr);
        min-height: 100vh;
      }

      .rail {
        position: sticky;
        top: 0;
        min-height: 100vh;
        align-self: start;
        padding: 18px;
        background:
          linear-gradient(140deg, rgba(47, 124, 98, 0.22), transparent 42%),
          var(--coal);
        color: #f4f7f2;
      }

      .brand {
        display: grid;
        gap: 12px;
        padding-bottom: 18px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.16);
      }

      .brand-lockup {
        display: grid;
        grid-template-columns: 44px minmax(0, 1fr);
        gap: 10px;
        align-items: center;
      }

      .brand-mark {
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        border-radius: 7px;
        background: #f4f7f2;
        color: var(--coal);
        font-family: "Cascadia Mono", Consolas, monospace;
        font-weight: 700;
      }

      .brand h1 {
        margin: 0;
        font-size: 20px;
        line-height: 1.05;
        letter-spacing: 0;
      }

      .brand p {
        margin: 2px 0 0;
        color: #bac5be;
        font-size: 12px;
      }

      .rail-status {
        display: grid;
        gap: 8px;
        padding: 12px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: var(--radius);
        color: #d9e1dc;
        font-size: 13px;
      }

      .nav {
        display: grid;
        gap: 8px;
        margin-top: 18px;
      }

      .nav button {
        display: grid;
        grid-template-columns: 26px minmax(0, 1fr);
        align-items: center;
        gap: 8px;
        width: 100%;
        border-color: transparent;
        background: transparent;
        color: #f4f7f2;
        text-align: left;
      }

      .nav button.active,
      .nav button:hover {
        border-color: #f4f7f2;
        background: #f4f7f2;
        color: var(--coal);
      }

      .nav-index {
        display: grid;
        place-items: center;
        height: 26px;
        border-radius: 5px;
        background: rgba(255, 255, 255, 0.12);
        font-family: "Cascadia Mono", Consolas, monospace;
        font-size: 11px;
      }

      .nav button.active .nav-index,
      .nav button:hover .nav-index {
        background: var(--mint-soft);
      }

      .main {
        min-width: 0;
      }

      .topbar {
        position: sticky;
        top: 0;
        z-index: 10;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 16px;
        align-items: center;
        padding: 16px 22px;
        border-bottom: 1px solid var(--line);
        background: rgba(237, 242, 239, 0.92);
        backdrop-filter: blur(16px);
      }

      .topbar h2 {
        margin: 0;
        font-size: 25px;
        letter-spacing: 0;
      }

      .topbar small {
        color: var(--soft-ink);
      }

      .top-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 8px;
      }

      .workspace {
        display: grid;
        gap: 18px;
        padding: 22px;
      }

      .notice {
        display: none;
        border: 1px solid var(--line-strong);
        border-left: 5px solid var(--cyan);
        border-radius: var(--radius);
        background: var(--surface);
        box-shadow: var(--shadow);
        padding: 12px 14px;
      }

      .notice.show {
        display: block;
      }

      .section {
        display: none;
      }

      .section.active {
        display: grid;
        gap: 18px;
      }

      .grid-2 {
        display: grid;
        grid-template-columns: minmax(0, 1.1fr) minmax(330px, 0.9fr);
        gap: 18px;
      }

      .grid-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 14px;
      }

      .surface {
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: rgba(251, 252, 248, 0.9);
        box-shadow: var(--shadow);
        overflow: hidden;
      }

      .surface-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 14px 15px;
        border-bottom: 1px solid var(--line);
        background: rgba(244, 247, 242, 0.92);
      }

      .surface-head h3 {
        margin: 0;
        font-size: 17px;
      }

      .surface-body {
        padding: 15px;
      }

      .metric {
        display: grid;
        gap: 8px;
        min-height: 108px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--surface);
        padding: 14px;
      }

      .metric span {
        color: var(--soft-ink);
        font-size: 12px;
        text-transform: uppercase;
      }

      .metric strong {
        font-size: 30px;
        line-height: 1;
      }

      .metric.mint {
        border-top: 5px solid var(--mint);
      }

      .metric.coral {
        border-top: 5px solid var(--coral);
      }

      .metric.cyan {
        border-top: 5px solid var(--cyan);
      }

      .metric.gold {
        border-top: 5px solid var(--gold);
      }

      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .full {
        grid-column: 1 / -1;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }

      .oauth-row {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .segmented {
        display: inline-flex;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        overflow: hidden;
        background: #fff;
      }

      .segmented button {
        border: 0;
        border-radius: 0;
        background: transparent;
        color: var(--coal);
      }

      .segmented button.active {
        background: var(--coal);
        color: #fff;
      }

      .status {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-height: 28px;
        border: 1px solid var(--line-strong);
        border-radius: 999px;
        background: #fff;
        padding: 4px 9px;
        font-size: 12px;
        white-space: nowrap;
      }

      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--faint);
      }

      .ok .dot,
      .healthy .dot,
      .high .dot,
      .active .dot,
      .connected .dot {
        background: var(--mint);
      }

      .warn .dot,
      .rate_limited .dot,
      .errored .dot,
      .exhausted .dot,
      .medium .dot,
      .low .dot {
        background: var(--gold);
      }

      .bad .dot,
      .invalid .dot,
      .disconnected .dot {
        background: var(--coral);
      }

      .table-wrap {
        overflow-x: auto;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 14px;
      }

      th,
      td {
        padding: 10px;
        border-bottom: 1px solid var(--line);
        text-align: left;
        vertical-align: top;
      }

      th {
        color: var(--soft-ink);
        font-size: 12px;
        text-transform: uppercase;
        background: var(--surface-2);
      }

      tr:last-child td {
        border-bottom: 0;
      }

      .code {
        overflow: auto;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: #141917;
        color: #e9f0ea;
        padding: 12px;
        font-family: "Cascadia Mono", Consolas, monospace;
        font-size: 13px;
        line-height: 1.55;
      }

      .muted {
        color: var(--soft-ink);
      }

      .hide {
        display: none !important;
      }

      .empty {
        border: 1px dashed var(--line-strong);
        border-radius: var(--radius);
        background: rgba(255, 255, 255, 0.55);
        color: var(--soft-ink);
        padding: 16px;
      }

      .ledger {
        display: grid;
        gap: 10px;
      }

      .ledger-row {
        display: grid;
        grid-template-columns: 136px minmax(0, 1fr);
        gap: 10px;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--line);
      }

      .ledger-row:last-child {
        border-bottom: 0;
        padding-bottom: 0;
      }

      .bars {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(32px, 1fr);
        align-items: end;
        gap: 8px;
        min-height: 220px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background:
          linear-gradient(rgba(17, 22, 20, 0.06) 1px, transparent 1px),
          #fff;
        background-size: 100% 44px;
        padding: 12px;
      }

      .bar-cell {
        display: grid;
        align-items: end;
        gap: 6px;
      }

      .bar {
        min-height: 6px;
        border-radius: 5px 5px 2px 2px;
        background: var(--mint);
      }

      .bar.error {
        background: var(--coral);
      }

      .bar-label {
        color: var(--soft-ink);
        font-size: 11px;
        overflow: hidden;
        text-align: center;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .network {
        display: grid;
        gap: 10px;
        min-height: 220px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background:
          linear-gradient(90deg, transparent 0 31px, rgba(40, 124, 139, 0.12) 31px 32px),
          linear-gradient(transparent 0 31px, rgba(40, 124, 139, 0.12) 31px 32px),
          #fff;
        background-size: 32px 32px;
        padding: 14px;
      }

      .node-line {
        display: grid;
        grid-template-columns: minmax(72px, 112px) minmax(0, 1fr) auto;
        align-items: center;
        gap: 10px;
      }

      .node-line .mono {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .node-bar {
        height: 8px;
        border-radius: 999px;
        background: linear-gradient(90deg, var(--mint), var(--cyan), var(--gold));
      }

      .mono {
        font-family: "Cascadia Mono", Consolas, monospace;
      }

      .nowrap {
        white-space: nowrap;
      }

      @media (max-width: 1040px) {
        .shell {
          grid-template-columns: 1fr;
        }

        .rail {
          position: relative;
          min-height: auto;
        }

        .nav {
          grid-template-columns: repeat(6, minmax(0, 1fr));
        }

        .grid-2,
        .grid-3 {
          grid-template-columns: 1fr;
        }
      }

      @media (max-width: 720px) {
        .topbar {
          grid-template-columns: 1fr;
        }

        .top-actions {
          justify-content: flex-start;
        }

        .workspace {
          padding: 14px;
        }

        .nav,
        .form-grid {
          grid-template-columns: 1fr;
        }

        .surface-head {
          display: grid;
        }

        table {
          min-width: 780px;
        }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <aside class="rail">
        <div class="brand">
          <div class="brand-lockup">
            <div class="brand-mark">GW</div>
            <div>
              <h1>Control Plane</h1>
              <p>LLM Gateway</p>
            </div>
          </div>
          <div class="rail-status" id="rail-status">
            <strong id="rail-tenant">Signed out</strong>
            <span id="rail-plan">No tenant session</span>
          </div>
        </div>
        <nav class="nav" aria-label="Console navigation">
          <button class="active" data-section="overview" type="button"><span class="nav-index">01</span><span>Overview</span></button>
          <button data-section="providers" type="button"><span class="nav-index">02</span><span>Providers</span></button>
          <button data-section="keys" type="button"><span class="nav-index">03</span><span>Keys</span></button>
          <button data-section="usage" type="button"><span class="nav-index">04</span><span>Usage</span></button>
          <button data-section="api" type="button"><span class="nav-index">05</span><span>API</span></button>
          <button data-section="settings" type="button"><span class="nav-index">06</span><span>Settings</span></button>
        </nav>
      </aside>

      <main class="main">
        <header class="topbar">
          <div>
            <h2 id="section-title">Overview</h2>
            <small id="section-subtitle">Gateway state, tenant access, and live routing posture.</small>
          </div>
          <div class="top-actions">
            <span id="auth-pill" class="status"><span class="dot"></span> Signed out</span>
            <button class="secondary" id="refresh-all" type="button">Refresh</button>
            <button class="secondary" id="logout-button" type="button">Logout</button>
          </div>
        </header>

        <div class="workspace">
          <div class="notice" id="notice"></div>

          <section class="section active" id="overview">
            <div class="grid-3">
              <div class="metric mint"><span>Providers</span><strong id="metric-providers">0</strong><small class="muted" id="metric-provider-detail">0 custom</small></div>
              <div class="metric cyan"><span>Keys</span><strong id="metric-keys">0</strong><small class="muted" id="metric-key-detail">0 healthy</small></div>
              <div class="metric coral"><span>Errors</span><strong id="metric-errors">0</strong><small class="muted">From usage ledger</small></div>
            </div>

            <div class="grid-2">
              <div class="surface">
                <div class="surface-head">
                  <div><h3>Access</h3></div>
                  <div class="segmented">
                    <button class="active" data-auth-tab="login" type="button">Login</button>
                    <button data-auth-tab="register" type="button">Register</button>
                    <button data-auth-tab="token" type="button">Token</button>
                  </div>
                </div>
                <div class="surface-body">
                  <form class="form-grid" id="login-form">
                    <label>Email<input id="login-email" autocomplete="email" type="email" placeholder="ops@example.com" required /></label>
                    <label>Password<input id="login-password" autocomplete="current-password" type="password" placeholder="Password" required /></label>
                    <div class="actions full">
                      <button type="submit">Login</button>
                      <button class="secondary" id="forgot-password" type="button">Forgot password</button>
                    </div>
                    <div class="oauth-row full">
                      <button class="secondary" data-oauth-provider="google" type="button">Google</button>
                      <button class="secondary" data-oauth-provider="x" type="button">X</button>
                    </div>
                  </form>

                  <form class="form-grid hide" id="register-form">
                    <label>Workspace<input id="register-name" autocomplete="organization" placeholder="Gateway Team" required /></label>
                    <label>Email<input id="register-email" autocomplete="email" type="email" placeholder="ops@example.com" required /></label>
                    <label>Password<input id="register-password" autocomplete="new-password" type="password" minlength="8" placeholder="At least 8 characters" required /></label>
                    <div class="actions full"><button type="submit">Create</button></div>
                  </form>

                  <div class="hide" id="token-panel">
                    <label>Gateway token<textarea id="token-input" spellcheck="false" placeholder="Paste a gateway token or Bearer token"></textarea></label>
                    <div class="actions" style="margin-top: 10px;">
                      <button id="save-token" type="button">Use token</button>
                      <button class="secondary" id="clear-token" type="button">Clear</button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="surface">
                <div class="surface-head">
                  <div><h3>Health</h3></div>
                  <span id="health-pill" class="status"><span class="dot"></span> Unknown</span>
                </div>
                <div class="surface-body ledger">
                  <div class="ledger-row"><span class="muted">Tenant</span><strong id="tenant-name">Not signed in</strong></div>
                  <div class="ledger-row"><span class="muted">Plan</span><strong id="tenant-plan">-</strong></div>
                  <div class="ledger-row"><span class="muted">Database</span><strong id="database-health">Admin secret required</strong></div>
                  <div class="ledger-row"><span class="muted">Redis</span><strong id="redis-health">Admin secret required</strong></div>
                  <label>Admin secret<input id="admin-secret" type="password" placeholder="X-Admin-Secret" /></label>
                  <div class="actions"><button id="check-health" type="button">Check</button></div>
                </div>
              </div>
            </div>

            <div class="surface">
              <div class="surface-head">
                <div><h3>Provider Mesh</h3></div>
                <span class="status ok"><span class="dot"></span> DB driven</span>
              </div>
              <div class="surface-body">
                <div class="network" id="provider-mesh"></div>
              </div>
            </div>
          </section>

          <section class="section" id="providers">
            <div class="grid-2">
              <div class="surface">
                <div class="surface-head">
                  <div><h3>Provider Registry</h3></div>
                  <button class="secondary" id="load-providers" type="button">Refresh</button>
                </div>
                <div class="surface-body">
                  <div class="table-wrap">
                    <table>
                      <thead><tr><th>Name</th><th>Auth</th><th>Health</th><th>State</th><th>Actions</th></tr></thead>
                      <tbody id="providers-table"></tbody>
                    </table>
                  </div>
                  <div class="empty hide" id="providers-empty">No providers loaded.</div>
                </div>
              </div>

              <div class="surface">
                <div class="surface-head">
                  <div><h3 id="provider-form-title">Provider Draft</h3></div>
                  <button class="secondary" id="reset-provider-form" type="button">Reset</button>
                </div>
                <div class="surface-body">
                  <form class="form-grid" id="provider-form">
                    <label>Name<input id="provider-name" placeholder="ScrapingBee" required /></label>
                    <label>Slug<input id="provider-slug" placeholder="scraping-bee" pattern="[a-z0-9-]+" required /></label>
                    <label class="full">Base URL<input id="provider-base-url" type="url" placeholder="https://app.scrapingbee.com/api/v1" required /></label>
                    <label>Auth strategy<select id="provider-auth-type">
                      <option value="bearer_header">Bearer header</option>
                      <option value="api_key_header">API key header</option>
                      <option value="query_param">Query parameter</option>
                      <option value="basic_auth">Basic auth</option>
                      <option value="custom_header">Custom header</option>
                    </select></label>
                    <label id="provider-header-wrap">Header name<input id="provider-header-name" placeholder="X-Api-Key" /></label>
                    <label id="provider-param-wrap">Query parameter<input id="provider-param-name" placeholder="api_key" /></label>
                    <label>Rate limited codes<input id="provider-rate-codes" placeholder="429" /></label>
                    <label>Exhausted codes<input id="provider-exhausted-codes" placeholder="402" /></label>
                    <label>Invalid key codes<input id="provider-invalid-codes" placeholder="401,403" /></label>
                    <label>Health path<input id="provider-health-path" placeholder="/v1/user" /></label>
                    <label class="full">Key pattern<input id="provider-key-pattern" placeholder="^sb-" /></label>
                    <div class="actions full">
                      <button id="save-provider" type="submit">Save</button>
                      <button class="secondary" id="validate-provider" type="button">Validate</button>
                    </div>
                    <label class="full">Validation test key<input id="provider-test-key" type="password" placeholder="Temporary key for validation only" /></label>
                  </form>
                </div>
              </div>
            </div>

            <div class="surface">
              <div class="surface-head">
                <div><h3>Detection</h3></div>
                <span id="detect-confidence" class="status"><span class="dot"></span> Not run</span>
              </div>
              <div class="surface-body form-grid">
                <label class="full">Input<textarea id="detect-input" placeholder="curl 'https://app.scrapingbee.com/api/v1/scrape?api_key=YOUR_KEY&url=https://example.com'"></textarea></label>
                <div class="actions full">
                  <button id="run-detect" type="button">Detect</button>
                  <button class="secondary" id="load-detected" type="button">Load draft</button>
                  <button class="secondary" id="save-detected" type="button">Save detected</button>
                </div>
                <label class="full">Detected config<textarea id="detect-output" readonly spellcheck="false"></textarea></label>
                <div class="full muted" id="detect-warnings"></div>
              </div>
            </div>
          </section>

          <section class="section" id="keys">
            <div class="grid-2">
              <div class="surface">
                <div class="surface-head">
                  <div><h3>Provider Keys</h3></div>
                  <button class="secondary" id="load-keys" type="button">Refresh</button>
                </div>
                <div class="surface-body">
                  <div class="table-wrap">
                    <table>
                      <thead><tr><th>Label</th><th>Provider</th><th>Status</th><th>Requests</th><th>Errors</th><th>Tokens</th><th>Actions</th></tr></thead>
                      <tbody id="keys-table"></tbody>
                    </table>
                  </div>
                  <div class="empty hide" id="keys-empty">No keys registered.</div>
                </div>
              </div>

              <div class="surface">
                <div class="surface-head"><div><h3>Add Key</h3></div></div>
                <div class="surface-body">
                  <form class="form-grid" id="key-form">
                    <label>Label<input id="key-label" placeholder="Production Groq" required /></label>
                    <label>Provider<select id="key-provider"></select></label>
                    <label class="full">Provider key<textarea id="key-value" spellcheck="false" placeholder="Submitted once and never rendered back" required></textarea></label>
                    <div class="actions full"><button id="add-key-submit" type="submit">Add key</button></div>
                  </form>
                </div>
              </div>
            </div>
          </section>

          <section class="section" id="usage">
            <div class="grid-3">
              <div class="metric mint"><span>Requests</span><strong id="metric-requests">0</strong></div>
              <div class="metric cyan"><span>Tokens</span><strong id="metric-tokens">0</strong></div>
              <div class="metric coral"><span>Errors</span><strong id="usage-errors">0</strong></div>
            </div>
            <div class="surface">
              <div class="surface-head">
                <div><h3>Usage Ledger</h3></div>
                <form class="actions" id="usage-filter">
                  <input id="usage-from" type="date" />
                  <input id="usage-to" type="date" />
                  <button class="secondary" id="usage-filter-submit" type="submit">Apply</button>
                </form>
              </div>
              <div class="surface-body">
                <div class="bars" id="usage-chart"></div>
                <div class="table-wrap" style="margin-top: 14px;">
                  <table>
                    <thead><tr><th>Date</th><th>Requests</th><th>Tokens</th><th>Errors</th></tr></thead>
                    <tbody id="usage-table"></tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>

          <section class="section" id="api">
            <div class="grid-2">
              <div class="surface">
                <div class="surface-head"><div><h3>Models</h3></div></div>
                <div class="surface-body">
                  <form class="form-grid" id="models-form">
                    <label>Built-in provider<select id="models-provider"></select></label>
                    <div class="actions"><button id="models-submit" type="submit">GET /v1/models</button></div>
                    <label class="full">Response<textarea id="models-output" readonly spellcheck="false"></textarea></label>
                  </form>
                </div>
              </div>

              <div class="surface">
                <div class="surface-head"><div><h3>Passthrough</h3></div></div>
                <div class="surface-body">
                  <form class="form-grid" id="proxy-form">
                    <label>Method<select id="proxy-method"><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option></select></label>
                    <label>Provider<select id="proxy-provider"></select></label>
                    <label class="full">Path<input id="proxy-path" placeholder="v2/users/me" required /></label>
                    <label class="full">Body<textarea id="proxy-body" spellcheck="false" placeholder="{ }"></textarea></label>
                    <div class="actions full"><button id="proxy-submit" type="submit">Send</button></div>
                    <label class="full">Response<textarea id="proxy-output" readonly spellcheck="false"></textarea></label>
                  </form>
                </div>
              </div>
            </div>
          </section>

          <section class="section" id="settings">
            <div class="grid-2">
              <div class="surface">
                <div class="surface-head"><div><h3>Local Console</h3></div></div>
                <div class="surface-body ledger">
                  <div class="ledger-row"><span class="muted">API base</span><strong id="api-base"></strong></div>
                  <div class="ledger-row"><span class="muted">Token storage</span><strong>localStorage</strong></div>
                  <div class="ledger-row"><span class="muted">Provider source</span><strong>ProviderConfig</strong></div>
                </div>
              </div>
              <div class="surface">
                <div class="surface-head"><div><h3>Route Surface</h3></div></div>
                <div class="surface-body">
                  <pre class="code">/api/providers
/api/providers/detect
/api/keys
/api/usage
/v1/chat/completions
/v1/models
/proxy/:providerSlug/*</pre>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>

    <script>
      (function () {
        var state = {
          token: normalizeToken(localStorage.getItem('llm_gateway_token')),
          tenant: null,
          providers: [],
          keys: [],
          usage: null,
          editingProviderSlug: '',
          detectedConfig: null
        };

        var builtInProviders = [
          { name: 'Groq', slug: 'groq', isBuiltIn: true },
          { name: 'OpenAI', slug: 'openai', isBuiltIn: true },
          { name: 'Anthropic', slug: 'anthropic', isBuiltIn: true },
          { name: 'Mistral', slug: 'mistral', isBuiltIn: true }
        ];

        var titles = {
          overview: ['Overview', 'Gateway state, tenant access, and live routing posture.'],
          providers: ['Providers', 'Built-in and tenant-owned provider configuration.'],
          keys: ['Keys', 'Encrypted provider credentials and pool readiness.'],
          usage: ['Usage', 'Tenant-scoped request, token, and error totals.'],
          api: ['API', 'Direct probes for OpenAI-compatible and passthrough routes.'],
          settings: ['Settings', 'Local console state and backend route surface.']
        };

        function el(id) {
          return document.getElementById(id);
        }

        function text(id, value) {
          var node = el(id);
          if (node) node.textContent = value == null ? '' : String(value);
        }

        function escapeHtml(value) {
          return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
        }

        function number(value) {
          return Number(value || 0).toLocaleString();
        }

        function normalizeToken(value) {
          return String(value || '').trim().replace(/^Bearer\\s+/i, '').trim();
        }

        function setStoredToken(value) {
          state.token = normalizeToken(value);
          if (state.token) localStorage.setItem('llm_gateway_token', state.token);
          else localStorage.removeItem('llm_gateway_token');
          return state.token;
        }

        function statusClass(value) {
          return String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
        }

        function statusLabel(value) {
          var raw = String(value || 'Unknown').replace(/_/g, ' ').toLowerCase();
          return raw.replace(/\\b[a-z]/g, function (letter) { return letter.toUpperCase(); });
        }

        function status(label, className) {
          return '<span class="status ' + escapeHtml(statusClass(className || label)) + '"><span class="dot"></span>' + escapeHtml(label || 'Unknown') + '</span>';
        }

        function setStatus(id, label, className) {
          var node = el(id);
          if (!node) return;
          node.className = 'status ' + statusClass(className || label);
          node.innerHTML = '<span class="dot"></span>' + escapeHtml(label || 'Unknown');
        }

        function showNotice(message, kind) {
          var notice = el('notice');
          notice.textContent = message;
          notice.className = 'notice show';
          notice.style.borderLeftColor = kind === 'error' ? 'var(--coral)' : kind === 'warn' ? 'var(--gold)' : 'var(--cyan)';
        }

        function clearNotice() {
          var notice = el('notice');
          notice.textContent = '';
          notice.className = 'notice';
        }

        function resetSensitiveInputs() {
          ['key-value', 'provider-test-key'].forEach(function (id) {
            var node = el(id);
            if (node) node.value = '';
          });
        }

        function updateControlState() {
          var hasToken = Boolean(state.token);
          [
            'load-providers',
            'save-provider',
            'validate-provider',
            'run-detect',
            'load-keys',
            'usage-filter-submit',
            'models-submit',
            'proxy-submit',
            'add-key-submit'
          ].forEach(function (id) {
            var node = el(id);
            if (node) node.disabled = !hasToken;
          });

          ['load-detected', 'save-detected'].forEach(function (id) {
            var node = el(id);
            if (node) node.disabled = !hasToken || !state.detectedConfig;
          });

          ['key-provider', 'models-provider', 'proxy-provider'].forEach(function (id) {
            var node = el(id);
            if (node) node.disabled = !hasToken || !node.options.length;
          });
        }

        function clearSession(removeToken) {
          if (removeToken) setStoredToken('');
          state.tenant = null;
          state.providers = [];
          state.keys = [];
          state.usage = null;
          state.editingProviderSlug = '';
          state.detectedConfig = null;
          resetSensitiveInputs();
          updateAuth();
          fillProviderForm(null);
          renderProviders();
          renderProviderOptions();
          renderKeys();
          renderUsage();
          setStatus('detect-confidence', 'Not run', '');
          text('detect-warnings', '');
          el('detect-output').value = '';
        }

        async function api(path, options) {
          var next = options || {};
          var headers = new Headers(next.headers || {});
          if (state.token) headers.set('Authorization', 'Bearer ' + state.token);
          if (next.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
          var response = await fetch(path, Object.assign({}, next, { headers: headers }));
          var textValue = await response.text();
          var payload = null;
          if (textValue) {
            try {
              payload = JSON.parse(textValue);
            } catch {
              payload = { raw: textValue };
            }
          }
          if (!response.ok) {
            var message = payload && payload.error ? payload.error.message : 'Request failed with status ' + response.status;
            var error = new Error(message);
            error.status = response.status;
            error.code = payload && payload.error ? payload.error.code : '';
            throw error;
          }
          return payload;
        }

        function updateAuth() {
          var label = state.tenant ? state.tenant.name : state.token ? 'Token ready' : 'Signed out';
          var cls = state.tenant || state.token ? 'ok' : '';
          setStatus('auth-pill', label, cls);
          text('rail-tenant', label);
          text('rail-plan', state.tenant ? state.tenant.plan : 'No tenant session');
          text('tenant-name', state.tenant ? state.tenant.name : 'Not signed in');
          text('tenant-plan', state.tenant ? state.tenant.plan : '-');
          el('token-input').value = state.token;
          updateControlState();
        }

        async function loadProfile() {
          if (!state.token) {
            state.tenant = null;
            updateAuth();
            return;
          }
          state.tenant = await api('/api/auth/me');
          updateAuth();
        }

        async function loadHealth(detailed) {
          var health = await api('/health');
          setStatus('health-pill', statusLabel(health.status), health.status);
          if (!detailed) return;
          var secret = el('admin-secret').value.trim();
          if (!secret) throw new Error('Admin secret is required.');
          var detail = await api('/health/detailed', { headers: { 'X-Admin-Secret': secret } });
          setStatus('health-pill', statusLabel(detail.status), detail.status);
          text('database-health', detail.database);
          text('redis-health', detail.redis);
        }

        async function loadProviders() {
          if (!state.token) {
            state.providers = [];
            renderProviders();
            renderProviderOptions();
            return;
          }
          var payload = await api('/api/providers');
          state.providers = payload.providers || [];
          renderProviders();
          renderProviderOptions();
        }

        function renderProviders() {
          var customCount = state.providers.filter(function (p) { return !p.isBuiltIn; }).length;
          text('metric-providers', number(state.providers.length));
          text('metric-provider-detail', customCount + ' custom');
          el('providers-empty').classList.toggle('hide', state.providers.length > 0);

          var tbody = el('providers-table');
          tbody.innerHTML = '';
          state.providers.forEach(function (provider) {
            var tr = document.createElement('tr');
            var auth = provider.authStrategy || {};
            var authLabel = auth.type || '-';
            if (auth.headerName) authLabel += ' / ' + auth.headerName;
            if (auth.paramName) authLabel += ' / ' + auth.paramName;
            tr.innerHTML =
              '<td><strong>' + escapeHtml(provider.name) + '</strong><br><span class="muted mono">' + escapeHtml(provider.slug) + '</span><br><span class="muted">' + escapeHtml(provider.baseUrl) + '</span></td>' +
              '<td>' + escapeHtml(authLabel) + '</td>' +
              '<td>' + escapeHtml(provider.healthCheckPath || '-') + '</td>' +
              '<td>' + status(provider.isBuiltIn ? 'Built-in' : 'Custom', provider.isBuiltIn ? 'ok' : 'medium') + '</td>' +
              '<td class="nowrap">' +
                (provider.isBuiltIn ? '' : '<button class="secondary" data-provider-action="edit" data-provider-slug="' + escapeHtml(provider.slug) + '" type="button">Edit</button> ') +
                (provider.isBuiltIn ? '' : '<button class="danger" data-provider-action="delete" data-provider-slug="' + escapeHtml(provider.slug) + '" type="button">Delete</button>') +
              '</td>';
            tbody.appendChild(tr);
          });

          var mesh = el('provider-mesh');
          mesh.innerHTML = '';
          state.providers.slice(0, 8).forEach(function (provider, index) {
            var row = document.createElement('div');
            row.className = 'node-line';
            row.innerHTML =
              '<span class="mono">' + escapeHtml(provider.slug) + '</span>' +
              '<span class="node-bar" style="width:' + (44 + ((index * 11) % 45)) + '%"></span>' +
              status(provider.isBuiltIn ? 'built-in' : 'custom', provider.isBuiltIn ? 'ok' : 'medium');
            mesh.appendChild(row);
          });
          if (!state.providers.length) mesh.innerHTML = '<div class="empty">No provider data loaded.</div>';
        }

        function renderProviderOptions() {
          var keyProvider = el('key-provider');
          var proxyProvider = el('proxy-provider');
          var modelsProvider = el('models-provider');
          keyProvider.innerHTML = '<option value="">Auto-detect</option>';
          proxyProvider.innerHTML = '';
          modelsProvider.innerHTML = '';
          if (!state.token) {
            proxyProvider.add(new Option('Sign in to load providers', ''));
            modelsProvider.add(new Option('Sign in to query models', ''));
            updateControlState();
            return;
          }

          var providerChoices = state.providers.length ? state.providers : builtInProviders;
          var modelChoices = state.providers.filter(function (provider) { return provider.isBuiltIn; });
          if (!modelChoices.length) modelChoices = builtInProviders;

          providerChoices.forEach(function (provider) {
            keyProvider.add(new Option(provider.name + ' (' + provider.slug + ')', provider.slug));
            proxyProvider.add(new Option(provider.name + ' (' + provider.slug + ')', provider.slug));
          });

          modelChoices.forEach(function (provider) {
            modelsProvider.add(new Option(provider.name, provider.slug.toUpperCase()));
          });
          if (!modelsProvider.options.length) modelsProvider.add(new Option('Groq', 'GROQ'));
          updateControlState();
        }

        function parseCodes(value, fallback) {
          var cleaned = value.trim();
          if (!cleaned) return fallback;
          return cleaned.split(',').map(function (item) { return Number(item.trim()); }).filter(function (item) { return Number.isInteger(item); });
        }

        function buildProviderPayload() {
          var authType = el('provider-auth-type').value;
          var authStrategy = { type: authType };
          if (authType === 'api_key_header' || authType === 'custom_header') authStrategy.headerName = el('provider-header-name').value.trim();
          if (authType === 'query_param') authStrategy.paramName = el('provider-param-name').value.trim();
          return {
            name: el('provider-name').value.trim(),
            slug: el('provider-slug').value.trim(),
            baseUrl: el('provider-base-url').value.trim(),
            authStrategy: authStrategy,
            rateLimitCodes: parseCodes(el('provider-rate-codes').value, [429]),
            exhaustedCodes: parseCodes(el('provider-exhausted-codes').value, [402]),
            invalidKeyCodes: parseCodes(el('provider-invalid-codes').value, [401, 403]),
            healthCheckPath: el('provider-health-path').value.trim() || null,
            keyPattern: el('provider-key-pattern').value.trim() || null
          };
        }

        function fillProviderForm(provider) {
          state.editingProviderSlug = provider && provider.slug ? provider.slug : '';
          text('provider-form-title', state.editingProviderSlug ? 'Edit Provider' : 'Provider Draft');
          el('provider-name').value = provider ? provider.name || '' : '';
          el('provider-slug').value = provider ? provider.slug || '' : '';
          el('provider-slug').disabled = !!state.editingProviderSlug;
          el('provider-base-url').value = provider ? provider.baseUrl || '' : '';
          el('provider-auth-type').value = provider && provider.authStrategy ? provider.authStrategy.type : 'bearer_header';
          el('provider-header-name').value = provider && provider.authStrategy ? provider.authStrategy.headerName || '' : '';
          el('provider-param-name').value = provider && provider.authStrategy ? provider.authStrategy.paramName || '' : '';
          el('provider-rate-codes').value = provider && provider.rateLimitCodes ? provider.rateLimitCodes.join(',') : '429';
          el('provider-exhausted-codes').value = provider && provider.exhaustedCodes ? provider.exhaustedCodes.join(',') : '402';
          el('provider-invalid-codes').value = provider && provider.invalidKeyCodes ? provider.invalidKeyCodes.join(',') : '401,403';
          el('provider-health-path').value = provider ? provider.healthCheckPath || '' : '';
          el('provider-key-pattern').value = provider ? provider.keyPattern || '' : '';
          if (!provider) el('provider-test-key').value = '';
          updateAuthFields();
        }

        function updateAuthFields() {
          var type = el('provider-auth-type').value;
          el('provider-header-wrap').classList.toggle('hide', !(type === 'api_key_header' || type === 'custom_header'));
          el('provider-param-wrap').classList.toggle('hide', type !== 'query_param');
        }

        function providerLabelForKey(key) {
          if (key.providerName && key.providerSlug) return key.providerName + ' (' + key.providerSlug + ')';
          if (key.providerSlug) return key.providerSlug;
          var provider = String(key.provider || '');
          var normalized = provider.toLowerCase();
          var match = state.providers.find(function (item) {
            return item.slug === normalized || item.slug.toUpperCase() === provider;
          });
          return match ? match.name + ' (' + match.slug + ')' : provider;
        }

        async function loadKeys() {
          if (!state.token) {
            state.keys = [];
            renderKeys();
            return;
          }
          var payload = await api('/api/keys');
          state.keys = payload.keys || [];
          renderKeys();
        }

        function renderKeys() {
          text('metric-keys', number(state.keys.length));
          var healthy = state.keys.filter(function (key) { return key.status === 'HEALTHY' && key.isEnabled; }).length;
          text('metric-key-detail', healthy + ' healthy');
          el('keys-empty').classList.toggle('hide', state.keys.length > 0);
          var tbody = el('keys-table');
          tbody.innerHTML = '';
          state.keys.forEach(function (key) {
            var tr = document.createElement('tr');
            tr.innerHTML =
              '<td><strong>' + escapeHtml(key.label) + '</strong><br><span class="muted">' + escapeHtml(key.keyHint || '') + '</span></td>' +
              '<td>' + escapeHtml(providerLabelForKey(key)) + '</td>' +
              '<td>' + status(statusLabel(key.status), key.status) + '<br><span class="muted">' + (key.isEnabled ? 'Enabled' : 'Disabled') + '</span></td>' +
              '<td>' + number(key.totalRequests) + '</td>' +
              '<td>' + number(key.totalErrors) + '</td>' +
              '<td>' + number(key.totalTokensUsed) + '</td>' +
              '<td class="nowrap"><button class="secondary" data-key-action="toggle" data-key-id="' + escapeHtml(key.id) + '" type="button">' + (key.isEnabled ? 'Disable' : 'Enable') + '</button> <button class="secondary" data-key-action="stats" data-key-id="' + escapeHtml(key.id) + '" type="button">Stats</button> <button class="danger" data-key-action="delete" data-key-id="' + escapeHtml(key.id) + '" type="button">Delete</button></td>';
            tbody.appendChild(tr);
          });
        }

        async function loadUsage() {
          if (!state.token) {
            state.usage = null;
            renderUsage();
            return;
          }
          var params = new URLSearchParams();
          if (el('usage-from').value) params.set('from', el('usage-from').value);
          if (el('usage-to').value) params.set('to', el('usage-to').value);
          var payload = await api('/api/usage' + (params.toString() ? '?' + params.toString() : ''));
          state.usage = payload;
          renderUsage();
        }

        function renderUsage() {
          var summary = state.usage && state.usage.summary ? state.usage.summary : {};
          var rows = state.usage && state.usage.timeSeries ? state.usage.timeSeries : [];
          text('metric-requests', number(summary.totalRequests));
          text('metric-tokens', number(summary.totalTokens));
          text('metric-errors', number(summary.totalErrors));
          text('usage-errors', number(summary.totalErrors));
          var tbody = el('usage-table');
          tbody.innerHTML = '';
          rows.forEach(function (row) {
            var tr = document.createElement('tr');
            tr.innerHTML = '<td>' + escapeHtml(row.date) + '</td><td>' + number(row.requests) + '</td><td>' + number(row.tokens) + '</td><td>' + number(row.errors) + '</td>';
            tbody.appendChild(tr);
          });
          var chart = el('usage-chart');
          chart.innerHTML = '';
          if (!rows.length) {
            chart.innerHTML = '<div class="empty">No usage data yet.</div>';
            return;
          }
          var max = rows.reduce(function (current, row) { return Math.max(current, row.requests, row.errors); }, 1);
          rows.slice(-18).forEach(function (row) {
            var cell = document.createElement('div');
            cell.className = 'bar-cell';
            var requestHeight = Math.max(6, Math.round((row.requests / max) * 180));
            var errorHeight = Math.max(0, Math.round((row.errors / max) * 180));
            cell.innerHTML = '<div class="bar" style="height:' + requestHeight + 'px"></div>' + (row.errors ? '<div class="bar error" style="height:' + errorHeight + 'px"></div>' : '') + '<div class="bar-label">' + escapeHtml(row.date.slice(5)) + '</div>';
            chart.appendChild(cell);
          });
        }

        async function refreshAll() {
          clearNotice();
          try {
            await loadHealth(false);
            if (!state.token) {
              clearSession(false);
              return;
            }
            await loadProfile();
            await Promise.all([loadProviders(), loadKeys(), loadUsage()]);
          } catch (error) {
            if (error.status === 401) {
              clearSession(true);
              showNotice('Session expired or token is invalid. Sign in again.', 'warn');
              return;
            }
            showNotice(error.message, 'error');
          }
        }

        async function runAction(action) {
          clearNotice();
          try {
            await action();
          } catch (error) {
            if (error.status === 401) {
              clearSession(true);
              showNotice('Session expired or token is invalid. Sign in again.', 'warn');
              return;
            }
            showNotice(error.message, 'error');
          }
        }

        function switchSection(id) {
          document.querySelectorAll('.section').forEach(function (section) {
            section.classList.toggle('active', section.id === id);
          });
          document.querySelectorAll('.nav button').forEach(function (button) {
            button.classList.toggle('active', button.getAttribute('data-section') === id);
          });
          text('section-title', titles[id][0]);
          text('section-subtitle', titles[id][1]);
        }

        document.querySelectorAll('.nav button').forEach(function (button) {
          button.addEventListener('click', function () {
            switchSection(button.getAttribute('data-section'));
          });
        });

        document.querySelectorAll('[data-auth-tab]').forEach(function (button) {
          button.addEventListener('click', function () {
            var tab = button.getAttribute('data-auth-tab');
            document.querySelectorAll('[data-auth-tab]').forEach(function (item) { item.classList.toggle('active', item === button); });
            el('login-form').classList.toggle('hide', tab !== 'login');
            el('register-form').classList.toggle('hide', tab !== 'register');
            el('token-panel').classList.toggle('hide', tab !== 'token');
          });
        });

        el('login-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          clearNotice();
          try {
            var payload = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: el('login-email').value, password: el('login-password').value }) });
            setStoredToken(payload.gatewayToken);
            state.tenant = payload.tenant;
            updateAuth();
            await refreshAll();
            showNotice('Tenant session opened.', 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('register-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          clearNotice();
          try {
            var payload = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: el('register-name').value, email: el('register-email').value, password: el('register-password').value }) });
            if (payload.gatewayToken) {
              setStoredToken(payload.gatewayToken);
              state.tenant = payload.tenant;
              updateAuth();
              await refreshAll();
              showNotice('Tenant created.', 'ok');
            } else {
              showNotice(payload.message || 'Check your email to confirm the account.', 'ok');
            }
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        document.querySelectorAll('[data-oauth-provider]').forEach(function (button) {
          button.addEventListener('click', function () {
            var provider = button.getAttribute('data-oauth-provider');
            window.location.href = '/api/auth/oauth/' + encodeURIComponent(provider) + '?next=/';
          });
        });

        el('forgot-password').addEventListener('click', async function () {
          clearNotice();
          try {
            var email = el('login-email').value.trim();
            if (!email) throw new Error('Enter your email first.');
            var payload = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: email }) });
            showNotice(payload.message || 'Password reset email sent.', 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('save-token').addEventListener('click', async function () {
          setStoredToken(el('token-input').value);
          updateAuth();
          await refreshAll();
        });

        el('clear-token').addEventListener('click', function () {
          clearSession(true);
          showNotice('Token cleared.', 'ok');
        });

        el('logout-button').addEventListener('click', async function () {
          try {
            if (state.token) await api('/api/auth/logout', { method: 'POST' });
          } catch (error) {
            showNotice(error.message, 'warn');
          }
          clearSession(true);
          await loadHealth(false);
          showNotice('Signed out.', 'ok');
        });

        el('refresh-all').addEventListener('click', refreshAll);
        el('check-health').addEventListener('click', async function () {
          try {
            await loadHealth(true);
            showNotice('Health refreshed.', 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('load-providers').addEventListener('click', function () { runAction(loadProviders); });
        el('provider-auth-type').addEventListener('change', updateAuthFields);
        el('reset-provider-form').addEventListener('click', function () { fillProviderForm(null); });

        el('provider-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          clearNotice();
          try {
            var payload = buildProviderPayload();
            if (state.editingProviderSlug) {
              var updatePayload = Object.assign({}, payload);
              delete updatePayload.slug;
              await api('/api/providers/' + encodeURIComponent(state.editingProviderSlug), { method: 'PATCH', body: JSON.stringify(updatePayload) });
              showNotice('Provider updated.', 'ok');
            } else {
              await api('/api/providers', { method: 'POST', body: JSON.stringify(payload) });
              showNotice('Provider saved.', 'ok');
            }
            fillProviderForm(null);
            await loadProviders();
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('validate-provider').addEventListener('click', async function () {
          clearNotice();
          try {
            var payload = buildProviderPayload();
            var result = await api('/api/providers/validate', {
              method: 'POST',
              body: JSON.stringify({ baseUrl: payload.baseUrl, authStrategy: payload.authStrategy, healthCheckPath: payload.healthCheckPath, testKey: el('provider-test-key').value })
            });
            showNotice(result.message, result.reachable ? 'ok' : 'warn');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('providers-table').addEventListener('click', async function (event) {
          var button = event.target.closest('button[data-provider-action]');
          if (!button) return;
          var action = button.getAttribute('data-provider-action');
          var slug = button.getAttribute('data-provider-slug');
          var provider = state.providers.find(function (item) { return item.slug === slug; });
          try {
            if (action === 'edit' && provider) fillProviderForm(provider);
            if (action === 'delete') {
              if (!confirm('Delete provider ' + slug + '?')) return;
              await api('/api/providers/' + encodeURIComponent(slug), { method: 'DELETE' });
              await loadProviders();
              showNotice('Provider deleted.', 'ok');
            }
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('run-detect').addEventListener('click', async function () {
          clearNotice();
          try {
            var result = await api('/api/providers/detect', { method: 'POST', body: JSON.stringify({ input: el('detect-input').value }) });
            state.detectedConfig = result.config;
            el('detect-output').value = JSON.stringify(result.config, null, 2);
            setStatus('detect-confidence', statusLabel(result.confidence), result.confidence);
            el('detect-warnings').textContent = (result.warnings || []).join(' ');
            updateControlState();
            showNotice(result.message, 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('load-detected').addEventListener('click', function () {
          if (!state.detectedConfig) return showNotice('No detected config available.', 'warn');
          fillProviderForm(state.detectedConfig);
        });

        el('save-detected').addEventListener('click', async function () {
          if (!state.detectedConfig) return showNotice('No detected config available.', 'warn');
          try {
            await api('/api/providers', { method: 'POST', body: JSON.stringify(state.detectedConfig) });
            await loadProviders();
            showNotice('Detected provider saved.', 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('load-keys').addEventListener('click', function () { runAction(loadKeys); });
        el('key-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          clearNotice();
          try {
            var provider = el('key-provider').value;
            var payload = { label: el('key-label').value, value: el('key-value').value };
            if (provider) payload.provider = provider;
            await api('/api/keys', { method: 'POST', body: JSON.stringify(payload) });
            el('key-value').value = '';
            await loadKeys();
            showNotice('Key added.', 'ok');
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('keys-table').addEventListener('click', async function (event) {
          var button = event.target.closest('button[data-key-action]');
          if (!button) return;
          var id = button.getAttribute('data-key-id');
          var action = button.getAttribute('data-key-action');
          var key = state.keys.find(function (item) { return item.id === id; });
          try {
            if (action === 'toggle' && key) {
              await api('/api/keys/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ isEnabled: !key.isEnabled }) });
              await loadKeys();
            }
            if (action === 'delete') {
              if (!confirm('Delete this key?')) return;
              await api('/api/keys/' + encodeURIComponent(id), { method: 'DELETE' });
              await loadKeys();
            }
            if (action === 'stats') {
              var stats = await api('/api/keys/' + encodeURIComponent(id) + '/stats');
              showNotice('Pool status: ' + stats.poolStatus + '; requests: ' + stats.totalRequests + '; tokens: ' + stats.totalTokensUsed, 'ok');
            }
          } catch (error) {
            showNotice(error.message, 'error');
          }
        });

        el('usage-filter').addEventListener('submit', async function (event) {
          event.preventDefault();
          await runAction(loadUsage);
        });

        el('models-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          try {
            var provider = el('models-provider').value;
            if (!provider) throw new Error('Choose a built-in provider first.');
            var payload = await api('/v1/models?provider=' + encodeURIComponent(provider));
            el('models-output').value = JSON.stringify(payload, null, 2);
          } catch (error) {
            el('models-output').value = '';
            showNotice(error.message, 'error');
          }
        });

        el('proxy-form').addEventListener('submit', async function (event) {
          event.preventDefault();
          try {
            var method = el('proxy-method').value;
            var provider = el('proxy-provider').value;
            var path = el('proxy-path').value.replace(/^\\/+/, '');
            if (!provider) throw new Error('Choose a provider first.');
            if (!path) throw new Error('Enter a passthrough path.');
            var request = { method: method };
            if (method !== 'GET' && method !== 'DELETE' && el('proxy-body').value.trim()) {
              var bodyValue = el('proxy-body').value;
              request.body = bodyValue;
              request.headers = {
                'Content-Type': /^[\\s\\r\\n]*[\\[{]/.test(bodyValue) ? 'application/json' : 'text/plain'
              };
            }
            var payload = await api('/proxy/' + encodeURIComponent(provider) + '/' + path, request);
            el('proxy-output').value = JSON.stringify(payload, null, 2);
          } catch (error) {
            el('proxy-output').value = '';
            showNotice(error.message, 'error');
          }
        });

        text('api-base', window.location.origin);
        updateAuth();
        updateAuthFields();
        renderProviders();
        renderProviderOptions();
        renderKeys();
        renderUsage();
        refreshAll();
      })();
    </script>
  </body>
</html>`;
}
