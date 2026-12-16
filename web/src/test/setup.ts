import { afterEach } from 'vitest'

import { forgetViews } from '@/lib/viewCache'

// Pages remember the last view they showed; start every test without those answers.
afterEach(() => forgetViews())
