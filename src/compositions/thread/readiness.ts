import { useContext } from 'react';
import { FrameContext } from '../../engine/FrameContext';

// Outside a FrameContext (dev harness, tests) behave like render mode so captures can wait on readiness.
export function useHoldsReadiness(): boolean {
  const ctx = useContext(FrameContext);
  return ctx ? ctx.mode === 'render' : true;
}
