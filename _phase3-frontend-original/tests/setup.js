'use strict';

// frontend/tests/setup.js
// Vitest setup file for jsdom environment.

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});
