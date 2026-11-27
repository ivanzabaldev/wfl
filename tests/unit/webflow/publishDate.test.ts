import { describe, expect, it } from 'vitest';
import { readPublishDate } from '../../../src/webflow/publishDate';
import { fixture } from '../helpers';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('readPublishDate', () => {
  it('reads the Webflow comment as an ISO date', () => {
    expect(readPublishDate(parse(fixture('products-1.html')))).toBe('2026-11-28T09:30:00.000Z');
  });

  it('returns the raw text when the date does not parse', () => {
    expect(
      readPublishDate(parse('<!DOCTYPE html><!-- Last Published: build 42 --><html></html>')),
    ).toBe('build 42');
  });

  it('returns null when the comment is missing', () => {
    expect(readPublishDate(parse('<!DOCTYPE html><!-- other --><html></html>'))).toBeNull();
  });
});
