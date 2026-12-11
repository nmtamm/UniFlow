import { RichText } from '@/components/ui';

interface MarkdownPreviewProps {
  text: string;
  framed?: boolean;
}

export function MarkdownPreview({ text, framed = true }: MarkdownPreviewProps) {
  const lines = text.split('\n');

  return (
    <div className={framed ? 'md-preview-box' : 'md-preview-box unframed'}>
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} style={{ height: '0.35rem' }} />;
        if (line.startsWith('# ')) {
          return (
            <h1 key={idx}>
              <RichText text={line.slice(2)} />
            </h1>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2 key={idx}>
              <RichText text={line.slice(3)} />
            </h2>
          );
        }
        if (line.startsWith('### ')) {
          return (
            <h3 key={idx}>
              <RichText text={line.slice(4)} />
            </h3>
          );
        }
        if (line === '---') {
          return <hr key={idx} />;
        }
        if (line.startsWith('- ')) {
          return (
            <ul key={idx}>
              <li>
                <RichText text={line.slice(2)} />
              </li>
            </ul>
          );
        }
        return (
          <p key={idx}>
            <RichText text={line} />
          </p>
        );
      })}
    </div>
  );
}
