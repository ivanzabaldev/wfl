/**
 * Auto-init entry for the browser bundles (dist/wfl.js, dist/wfl.min.js).
 * Has no exports on purpose: the IIFE build then creates no global besides `window.wfl`.
 */
import { install } from './api';

if (typeof window !== 'undefined') {
  install(window);
}
