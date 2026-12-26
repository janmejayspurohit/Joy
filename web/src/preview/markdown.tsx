import type { Components } from 'react-markdown';
import './markdown.css';

// A previewed file cannot open links or load pictures.
export const MARKDOWN_COMPONENTS: Components = {
  a({ children }) { return <span>{children}</span>; },
  img({ alt }) { return <span>{alt}</span>; },
};
