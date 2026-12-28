/**
 * Runs in the page's MAIN world so it shares `window` with the app under test.
 * Never imports Chrome APIs; forwards raw events via window.postMessage to content.ts.
 */
(() => {
  const win = window as unknown as Record<string, unknown>;
  if (win.__FRAMEPIN_MAIN_INSTALLED__) return;
  win.__FRAMEPIN_MAIN_INSTALLED__ = true;

  const absNow = () => performance.timeOrigin + performance.now();
  const makeId = () =>
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  const readRequestBodySnippet = async (
    request: Request,
    effectiveContentType?: string,
  ): Promise<string | undefined> => {
    const contentType =
      effectiveContentType || request.headers.get('content-type') || '';
    if (!/^(application\/(json|[^;]+\+json)|text\/)/i.test(contentType)) {
      return undefined;
    }

    const body = request.clone().body;
    if (!body) return undefined;

    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (totalBytes < 4096) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const chunk = value.subarray(0, 4096 - totalBytes);
        chunks.push(chunk);
        totalBytes += chunk.byteLength;
        if (chunk.byteLength < value.byteLength) break;
      }
    } catch {
      return undefined;
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
  };

  const emit = (payload: Record<string, unknown>) => {
    window.postMessage({ source: 'framepin-main', payload }, '*');
  };

  // 1. Wrap window.fetch
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const startAbsMs = absNow();
    const method = (
      init?.method ||
      (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const reqHeaders: Record<string, string> = {};
    try {
      const h = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      h.forEach((v, k) => {
        reqHeaders[k] = v;
      });
    } catch {
      // Ignore unreadable headers
    }

    const reqBodySnippetPromise =
      typeof init?.body === 'string'
        ? Promise.resolve(init.body.slice(0, 4096))
        : init?.body == null && input instanceof Request
          ? readRequestBodySnippet(
              input,
              reqHeaders['content-type'],
            ).catch(() => undefined)
          : Promise.resolve(undefined);

    try {
      const response = await origFetch(input, init);
      const durationMs = Math.max(0, Math.round(absNow() - startAbsMs));
      const reqBodySnippet = await reqBodySnippetPromise;

      const resHeaders: Record<string, string> = {};
      response.headers.forEach((v, k) => {
        resHeaders[k] = v;
      });

      let resBodySnippet: string | undefined;
      try {
        const cloned = response.clone();
        const text = await cloned.text();
        resBodySnippet = text.slice(0, 4096);
      } catch {
        // Opaque or unreadable response body
      }

      emit({
        id: makeId(),
        type: 'network',
        absTimeMs: startAbsMs,
        durationMs,
        method,
        url,
        status: response.status,
        ok: response.ok,
        reqHeaders,
        resHeaders,
        reqBodySnippet,
        resBodySnippet,
      });

      return response;
    } catch (err) {
      const durationMs = Math.max(0, Math.round(absNow() - startAbsMs));
      emit({
        id: makeId(),
        type: 'network',
        absTimeMs: startAbsMs,
        durationMs,
        method,
        url,
        status: 0,
        ok: false,
        reqHeaders,
        reqBodySnippet: await reqBodySnippetPromise,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };

  // 2. Wrap XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  const xhrMeta = new WeakMap<
    XMLHttpRequest,
    { method: string; url: string; startAbsMs: number }
  >();

  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    xhrMeta.set(this, {
      method: method.toUpperCase(),
      url: String(url),
      startAbsMs: absNow(),
    });
    return origOpen.apply(this, [method, url, ...(rest as [boolean, string?, string?])]);
  };

  XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    const meta = xhrMeta.get(this);
    if (meta) {
      meta.startAbsMs = absNow();
      const reqBodySnippet = typeof body === 'string' ? body.slice(0, 4096) : undefined;
      this.addEventListener('loadend', () => {
        const durationMs = Math.max(0, Math.round(absNow() - meta.startAbsMs));
        let resBodySnippet: string | undefined;
        try {
          if (typeof this.responseText === 'string') {
            resBodySnippet = this.responseText.slice(0, 4096);
          }
        } catch {
          // Ignore non-text XHR responses (e.g., arraybuffer/blob)
        }
        emit({
          id: makeId(),
          type: 'network',
          absTimeMs: meta.startAbsMs,
          durationMs,
          method: meta.method,
          url: meta.url,
          status: this.status,
          ok: this.status >= 200 && this.status < 400,
          reqBodySnippet,
          resBodySnippet,
        });
      });
    }
    return origSend.call(this, body);
  };

  // 3. Wrap console.error & console.warn
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      const message = args
        .map((a) => {
          if (a instanceof Error) return a.message;
          if (typeof a === 'string') return a;
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        })
        .join(' ')
        .slice(0, 4096);

      const firstErr = args.find((a): a is Error => a instanceof Error);
      emit({
        id: makeId(),
        type: 'console',
        absTimeMs: absNow(),
        level,
        message,
        stack: firstErr?.stack?.slice(0, 8192),
      });

      orig(...args);
    };
  }

  // 4. Capture user clicks (skipping password fields & [data-framepin-ignore])
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const isPassword =
        target instanceof HTMLInputElement && target.type.toLowerCase() === 'password';
      const isIgnored = Boolean(target.closest('[data-framepin-ignore]'));

      const selectorParts = [target.tagName.toLowerCase()];
      if (target.id) selectorParts.push(`#${target.id}`);
      else if (typeof target.className === 'string' && target.className.trim()) {
        const firstClass = target.className.trim().split(/\s+/)[0];
        if (firstClass) selectorParts.push(`.${firstClass}`);
      }

      const text =
        isPassword || isIgnored
          ? undefined
          : (target.textContent || '').trim().slice(0, 120) || undefined;

      emit({
        id: makeId(),
        type: 'click',
        absTimeMs: absNow(),
        selector: selectorParts.join(''),
        tagName: target.tagName,
        text,
        x: Math.round(event.clientX),
        y: Math.round(event.clientY),
      });
    },
    true,
  );
})();
