import { render } from '@testing-library/react';
import { axe } from 'jest-axe';
import { expect, it } from 'vitest';

import { Button } from './button.js';

it('has no accessibility violations', async () => {
  const { container } = render(<Button label="Save" />);
  expect(await axe(container)).toHaveNoViolations();
});
