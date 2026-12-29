import type { CSSProperties } from 'react';

const LATIN_RE = /\p{Script=Latin}/u;

const DEFAULT_RUBY_STYLE: CSSProperties = {
  rubyPosition: 'over',
};

const DEFAULT_RT_STYLE: CSSProperties = {
  fontSize: '0.68em',
  fontWeight: 400,
};

const LATIN_RUBY_STYLE: CSSProperties = {
  rubyPosition: 'over',
  rubyAlign: 'center',
  marginInline: '0.06em',
};

const LATIN_RT_STYLE: CSSProperties = {
  fontSize: '0.5em',
  fontWeight: 400,
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, var(--font-body), sans-serif',
  letterSpacing: '-0.02em',
  paddingInline: '0.2em',
  opacity: 0.78,
};

/** 渲染单个歌词注音：拉丁注音（台罗/拼音/粤拼等）采用紧凑无衬线与呼吸间距，避免粘连 */
export function LyricRuby({ base, ruby }: { base: string; ruby: string }) {
  const isLatin = LATIN_RE.test(ruby);
  return (
    <ruby style={isLatin ? LATIN_RUBY_STYLE : DEFAULT_RUBY_STYLE}>
      {base}
      <rp>(</rp>
      <rt style={isLatin ? LATIN_RT_STYLE : DEFAULT_RT_STYLE}>{ruby}</rt>
      <rp>)</rp>
    </ruby>
  );
}
