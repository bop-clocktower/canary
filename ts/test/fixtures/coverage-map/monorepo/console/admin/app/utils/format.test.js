const { formatPoints } = require('./format');

test('formats points with a thousands separator', () => {
  expect(formatPoints(1200)).toBe('1,200');
});
