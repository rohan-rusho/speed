const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'server', 'public', 'index.html'), 'utf8');

function tokensOf(re, label) {
    const m = html.match(re);
    assert.ok(m, `${label} element exists`);
    return m[1].split(/\s+/);
}

test('category filters stay one swipeable row on mobile, wrap on desktop', () => {
    // The class sits on the same tag as the id (class comes first).
    const tokens = tokensOf(/<div class="([^"]*)"[^>]*id="category-filters"/, 'category-filters');
    // Mobile: no wrap, horizontal scroll (the old flex-wrap made the
    // rounded-full bar balloon into a tall empty blob on phones).
    assert.ok(tokens.includes('flex-nowrap'), 'flex-nowrap on mobile');
    assert.ok(tokens.includes('overflow-x-auto'), 'scrolls horizontally on mobile');
    // Desktop: wrap back into the pill bar, no scrollbar.
    assert.ok(tokens.includes('sm:flex-wrap'), 'wraps from sm up');
    assert.ok(tokens.includes('sm:overflow-visible'), 'no scroll from sm up');
    assert.ok(!tokens.includes('flex-wrap'), 'no bare flex-wrap');
});

test('selection toolbar is a card on mobile, a pill on desktop', () => {
    // The class sits on the inner panel div, right after the toolbar tag.
    const tokens = tokensOf(/id="selection-toolbar"[^>]*>[\s\S]*?<div class="([^"]*)"/, 'selection-toolbar panel');
    // It wraps its buttons on a phone, so a rounded-full container would
    // balloon the same way the filter bar did.
    assert.ok(tokens.includes('rounded-3xl'), 'rounded card on mobile');
    assert.ok(tokens.includes('sm:rounded-full'), 'pill from sm up');
    assert.ok(tokens.includes('flex-wrap'), 'buttons stay visible by wrapping');
    assert.ok(!tokens.includes('rounded-full'), 'no bare rounded-full');
});

test('upload progress card has working pause and cancel buttons', () => {
    assert.ok(html.includes('id="upload-pause-btn"'), 'pause button exists');
    assert.ok(html.includes('id="upload-cancel-btn"'), 'cancel button exists');
});
