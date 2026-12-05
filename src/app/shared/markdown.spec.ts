import { renderMarkdown } from './markdown';

function html(text: string, linkable: readonly number[] = []): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderMarkdown(text, linkable);
  return host;
}

describe('renderMarkdown', () => {
  it('renders basic Markdown', () => {
    const el = html('Use **`useFactory`**.\n\n- one\n- two');
    expect(el.querySelector('strong code')?.textContent).toBe('useFactory');
    expect(el.querySelectorAll('li')).toHaveLength(2);
  });

  it('renders fenced code blocks', () => {
    const el = html('```ts\nconst a = 1;\n```');
    expect(el.querySelector('pre code')?.textContent).toContain('const a = 1;');
  });

  describe('sanitising untrusted output', () => {
    it('removes script tags and event handlers', () => {
      const el = html('<script>window.hacked = true</script><img src=x onerror="alert(1)">text');
      expect(el.querySelector('script')).toBeNull();
      expect(el.querySelector('img')).toBeNull();
      expect(el.innerHTML).not.toContain('onerror');
      expect(el.textContent).toContain('text');
    });

    it('removes iframes, forms, styles and SVG', () => {
      const el = html(
        '<iframe src="https://evil.test"></iframe><form action="https://evil.test"><input></form>' +
          '<style>body{display:none}</style><svg onload="alert(1)"></svg>ok',
      );
      for (const tag of ['iframe', 'form', 'input', 'style', 'svg']) {
        expect(el.querySelector(tag)).toBeNull();
      }
    });

    it('strips attributes other than href and title', () => {
      const el = html(
        '<a href="https://docs.nestjs.com" onclick="x()" style="color:red" id="a">t</a>',
      );
      const anchor = el.querySelector('a');
      expect(anchor?.getAttribute('onclick')).toBeNull();
      expect(anchor?.getAttribute('style')).toBeNull();
      expect(anchor?.getAttribute('id')).toBeNull();
    });

    it.each([
      ['javascript', '[x](javascript:alert(1))'],
      ['data', '[x](data:text/html;base64,PHNjcmlwdD4=)'],
      ['http', '[x](http://docs.nestjs.com/guards)'],
      ['mailto', '[x](mailto:a@b.c)'],
      ['relative', '[x](/guards)'],
      ['protocol-relative', '[x](//evil.test)'],
      ['raw html javascript', '<a href="javascript:alert(1)">x</a>'],
      ['mixed case', '<a href="JaVaScRiPt:alert(1)">x</a>'],
    ])('drops %s links', (_name, markdown) => {
      const el = html(markdown);
      expect(el.querySelector('a[href]')).toBeNull();
      expect(el.textContent).toContain('x');
    });

    it('keeps https links and opens them safely in a new tab', () => {
      const el = html('[Guards](https://docs.nestjs.com/guards)');
      const anchor = el.querySelector('a');
      expect(anchor?.getAttribute('href')).toBe('https://docs.nestjs.com/guards');
      expect(anchor?.getAttribute('target')).toBe('_blank');
      expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('does not let a model-written anchor pose as a citation link', () => {
      const el = html('<a class="cite" href="https://evil.test" data-cite="1">[1]</a>', [1]);
      const anchor = el.querySelector('a');
      expect(anchor?.getAttribute('data-cite')).toBeNull();
      expect(anchor?.getAttribute('class')).toBeNull();
      expect(anchor?.getAttribute('target')).toBe('_blank');
    });
  });

  describe('citation markers', () => {
    it('links a marker only when its citation event has arrived', () => {
      const el = html('Use it [1] and also this [2].', [1]);
      const links = el.querySelectorAll('a.cite');
      expect(links).toHaveLength(1);
      expect(links[0]?.textContent).toBe('[1]');
      expect(links[0]?.getAttribute('data-cite')).toBe('1');
      expect(el.textContent).toContain('this [2].');
    });

    it('leaves every marker as plain text before any citation arrives', () => {
      const el = html('Streaming text [1][2]');
      expect(el.querySelector('a')).toBeNull();
      expect(el.textContent.trim()).toBe('Streaming text [1][2]');
    });

    it('links adjacent markers and repeated markers', () => {
      const el = html('Both [1][3] and again [1].', [1, 3]);
      expect(Array.from(el.querySelectorAll('a.cite')).map((a) => a.textContent)).toEqual([
        '[1]',
        '[3]',
        '[1]',
      ]);
    });

    it('treats a marker that was split across deltas like any other once concatenated', () => {
      const answer = ['Use `inject` [', '1]. Done.'].join('');
      expect(html(answer, [1]).querySelectorAll('a.cite')).toHaveLength(1);
    });

    it('does not link markers inside code or existing links', () => {
      const el = html('`arr[1]` and [see [1]](https://docs.nestjs.com)\n\n```\nx[1]\n```', [1]);
      expect(el.querySelectorAll('a.cite')).toHaveLength(0);
    });

    it('does not touch non-numeric brackets', () => {
      const el = html('Array [a] and [1a] and [] stay.', [1]);
      expect(el.querySelector('a')).toBeNull();
    });

    it('gives marker links an accessible name and a hash target', () => {
      const anchor = html('Yes [2].', [2]).querySelector('a.cite');
      expect(anchor?.getAttribute('aria-label')).toBe('Source 2');
      expect(anchor?.getAttribute('href')).toBe('#source-2');
    });
  });
});
