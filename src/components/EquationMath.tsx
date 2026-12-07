import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface EquationMathProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

export function EquationMath({
  latex,
  displayMode = false,
  className = '',
}: EquationMathProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      });
    } catch {
      return '';
    }
  }, [latex, displayMode]);

  if (!html) {
    return <code className={className}>{latex}</code>;
  }

  return (
    <span
      className={className}
      // KaTeX runs with trust:false and produces sanitized math HTML
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
