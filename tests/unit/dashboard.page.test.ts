import { describe, expect, it, vi } from 'vitest';
import { renderDashboardPage } from '../../src/modules/ui/dashboard.page.js';

type Listener = (event?: { preventDefault?: () => void; target?: FakeElement }) => unknown;

class FakeClassList {
  constructor(private readonly owner: FakeElement) {}

  toggle(name: string, force?: boolean): boolean {
    const classes = new Set(this.owner.className.split(/\s+/).filter(Boolean));
    const shouldAdd = force ?? !classes.has(name);
    if (shouldAdd) classes.add(name);
    else classes.delete(name);
    this.owner.className = [...classes].join(' ');
    return shouldAdd;
  }
}

class FakeElement {
  readonly children: FakeElement[] = [];
  readonly classList = new FakeClassList(this);
  readonly listeners: Record<string, Listener[]> = {};
  readonly options: Array<{ text: string; value: string }> = [];
  className = '';
  disabled = false;
  style: Record<string, string> = {};
  textContent = '';
  value = '';
  private html = '';

  constructor(
    readonly id: string,
    private readonly attrs: Record<string, string> = {},
  ) {
    this.className = attrs.class ?? '';
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.html = String(value);
    if (this.id === 'key-provider' || this.id === 'proxy-provider' || this.id === 'models-provider') {
      this.options.length = 0;
      for (const match of this.html.matchAll(/<option(?:\s+value="([^"]*)")?[^>]*>([^<]*)<\/option>/g)) {
        this.add({ value: match[1] ?? match[2] ?? '', text: match[2] ?? '' });
      }
    }
  }

  add(option: { text: string; value: string }): void {
    this.options.push(option);
    if (this.options.length === 1) this.value = option.value;
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  addEventListener(event: string, listener: Listener): void {
    this.listeners[event] ??= [];
    this.listeners[event].push(listener);
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  closest(): FakeElement | null {
    return this;
  }
}

function getAttribute(attrs: string, name: string): string | undefined {
  const pattern = new RegExp(`${name}="([^"]*)"`);
  return pattern.exec(attrs)?.[1];
}

function createDashboardHarness(options?: {
  fetch?: (path: string, init?: RequestInit) => Promise<Response>;
  storage?: Record<string, string>;
}) {
  const html = renderDashboardPage();
  const elements = new Map<string, FakeElement>();
  const navButtons: FakeElement[] = [];
  const authTabs: FakeElement[] = [];
  const oauthButtons: FakeElement[] = [];
  const sections = ['overview', 'providers', 'keys', 'usage', 'api', 'settings'];

  function ensureElement(id: string, attrs: Record<string, string> = {}): FakeElement {
    let element = elements.get(id);
    if (!element) {
      element = new FakeElement(id, attrs);
      elements.set(id, element);
    }
    return element;
  }

  for (const match of html.matchAll(/id="([^"]+)"/g)) {
    if (match[1]) ensureElement(match[1]);
  }

  for (const match of html.matchAll(/<button\b([^>]*)>/g)) {
    const attrs = match[1] ?? '';
    const id = getAttribute(attrs, 'id') ?? `button-${navButtons.length}-${authTabs.length}-${oauthButtons.length}`;
    const record: Record<string, string> = {};
    for (const attr of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) {
      if (attr[1] && attr[2] !== undefined) record[attr[1]] = attr[2];
    }
    const element = ensureElement(id, record);
    if (record.class) element.className = record.class;
    if (record['data-section']) navButtons.push(element);
    if (record['data-auth-tab']) authTabs.push(element);
    if (record['data-oauth-provider']) oauthButtons.push(element);
  }

  const document = {
    getElementById: (id: string) => ensureElement(id),
    createElement: (tagName: string) => new FakeElement(tagName),
    querySelectorAll: (selector: string) => {
      if (selector === '.nav button') return navButtons;
      if (selector === '[data-auth-tab]') return authTabs;
      if (selector === '[data-oauth-provider]') return oauthButtons;
      if (selector === '.section') return sections.map((id) => ensureElement(id));
      return [];
    },
  };

  const storage = new Map(Object.entries(options?.storage ?? {}));
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };

  const fetch =
    options?.fetch ??
    vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  if (!script) throw new Error('Dashboard script not found.');

  const runScript = new Function('document', 'localStorage', 'window', 'fetch', 'Option', 'confirm', script);
  runScript(
    document,
    localStorage,
    { location: { origin: 'http://localhost:3000', href: '' } },
    fetch,
    function Option(this: { text: string; value: string }, text: string, value: string) {
      this.text = text;
      this.value = value;
    },
    () => true,
  );

  return { elements, fetch, localStorage };
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('dashboard page', () => {
  it('boots the signed-out console without enabling authenticated actions', async () => {
    const harness = createDashboardHarness();

    await flushAsync();

    expect(harness.fetch).toHaveBeenCalledWith('/health', expect.any(Object));
    expect(harness.elements.get('load-providers')?.disabled).toBe(true);
    expect(harness.elements.get('add-key-submit')?.disabled).toBe(true);
    expect(harness.elements.get('proxy-provider')?.options[0]).toMatchObject({
      text: 'Sign in to load providers',
      value: '',
    });
  });

  it('normalizes pasted bearer tokens and clears invalid sessions', async () => {
    const authHeaders: string[] = [];
    const harness = createDashboardHarness({
      fetch: vi.fn(async (path: string, init?: RequestInit) => {
        if (path === '/health') {
          return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
        }

        if (path === '/api/auth/me') {
          authHeaders.push((init?.headers as Headers).get('Authorization') ?? '');
          return new Response(
            JSON.stringify({
              error: {
                code: 'UNAUTHORIZED',
                message: 'Invalid or expired token',
                type: 'gateway_error',
              },
            }),
            { status: 401 },
          );
        }

        throw new Error(`Unexpected fetch path: ${path}`);
      }),
    });

    await flushAsync();
    const tokenInput = harness.elements.get('token-input');
    tokenInput!.value = 'Bearer bad-token';

    await harness.elements.get('save-token')!.listeners.click![0]!();

    expect(authHeaders).toEqual(['Bearer bad-token']);
    expect(harness.localStorage.getItem('llm_gateway_token')).toBeNull();
    expect(tokenInput?.value).toBe('');
    expect(harness.elements.get('notice')?.textContent).toContain('Session expired');
    expect(harness.elements.get('load-providers')?.disabled).toBe(true);
  });
});
