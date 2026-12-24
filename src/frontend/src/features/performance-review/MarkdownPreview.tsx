import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownPreviewProps {
  text: string;
  framed?: boolean;
}

export function MarkdownPreview({ text, framed = true }: MarkdownPreviewProps) {
  return (
    <div className={framed ? 'md-preview-box' : 'md-preview-box unframed'}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
          table: ({ children, ...props }) => (
            <div className="md-preview-table-wrap">
              <table {...props}>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
