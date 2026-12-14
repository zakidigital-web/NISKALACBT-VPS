import React, { useMemo } from 'react';
import katex from 'katex';

interface MathTextProps {
  text?: string | null;
  className?: string;
}

interface TextSegment {
  type: 'text' | 'inline-math' | 'block-math';
  content: string;
}

/**
 * Splits mixed Indonesian text & LaTeX equations ($...$, $$...$$, \(...\), \[...\])
 * into safe tokens rendered via KaTeX without allowing arbitrary HTML injection.
 */
function parseMathSegments(input: string): TextSegment[] {
  if (!input) return [];
  const pattern = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\])+?(?<!\s)\$)/g;
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        content: input.slice(lastIndex, match.index),
      });
    }

    const token = match[0];
    if (token.startsWith('$$') && token.endsWith('$$')) {
      segments.push({ type: 'block-math', content: token.slice(2, -2).trim() });
    } else if (token.startsWith('\\[') && token.endsWith('\\]')) {
      segments.push({ type: 'block-math', content: token.slice(2, -2).trim() });
    } else if (token.startsWith('\\(') && token.endsWith('\\)')) {
      segments.push({ type: 'inline-math', content: token.slice(2, -2).trim() });
    } else if (token.startsWith('$') && token.endsWith('$')) {
      segments.push({ type: 'inline-math', content: token.slice(1, -1).trim() });
    } else {
      segments.push({ type: 'text', content: token });
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      content: input.slice(lastIndex),
    });
  }

  return segments;
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  const segments = useMemo(() => parseMathSegments(text || ''), [text]);

  if (!text) return null;

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.content}</React.Fragment>;
        }
        try {
          const renderedHtml = katex.renderToString(seg.content, {
            displayMode: seg.type === 'block-math',
            throwOnError: false,
            strict: 'ignore',
            trust: false,
          });
          if (seg.type === 'block-math') {
            return (
              <span
                key={idx}
                className="my-2 block overflow-x-auto py-1"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            );
          }
          return (
            <span
              key={idx}
              className="inline-block align-baseline mx-0.5"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          );
        } catch {
          return (
            <code key={idx} className="font-mono text-xs bg-slate-100 px-1 rounded">
              {seg.content}
            </code>
          );
        }
      })}
    </span>
  );
};
