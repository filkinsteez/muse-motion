// React 19 types dropped the global JSX namespace; CONTRACT.md signatures use `JSX.Element`.
import type { JSX as ReactJSX } from 'react';

declare global {
  namespace JSX {
    type Element = ReactJSX.Element;
    type IntrinsicElements = ReactJSX.IntrinsicElements;
  }
}
