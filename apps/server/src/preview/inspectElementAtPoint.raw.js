// oxlint-disable-next-line no-unused-vars -- Chrome evaluates this function in the page.
function inspectElementAtPoint(x, y) {
  const element = document.elementFromPoint(x, y);
  if (!element || !["http:", "https:"].includes(location.protocol)) return null;
  const segments = [];
  let current = element;
  while (current && segments.length < 24) {
    const tag = CSS.escape(current.localName);
    const parent = current.parentElement;
    const index = parent ? Array.prototype.indexOf.call(parent.children, current) + 1 : 0;
    segments.unshift(index ? tag + ":nth-child(" + index + ")" : tag);
    current = parent;
  }
  const selector = segments.join(" > ");
  return {
    pageUrl: (location.origin + location.pathname).slice(0, 2048),
    pageTitle: document.title.slice(0, 2048) || null,
    tagName: element.localName.slice(0, 255),
    selector: current || selector.length > 2048 ? null : selector,
    htmlPreview: "",
    componentName: null,
    source: null,
    styles: "",
  };
}
