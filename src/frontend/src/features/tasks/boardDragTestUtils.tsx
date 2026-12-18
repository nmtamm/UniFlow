import { act } from '@testing-library/react';
import type { DropResult, OnDragEndResponder, OnDragStartResponder } from '@hello-pangea/dnd';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';

const drag = vi.hoisted(() => ({
  start: null as OnDragStartResponder | null,
  end: null as OnDragEndResponder | null,
}));

export { drag };

vi.mock('@hello-pangea/dnd', async (importOriginal) => {
  const dnd = await importOriginal<typeof import('@hello-pangea/dnd')>();
  return {
    ...dnd,
    DragDropContext: (props: ComponentProps<typeof dnd.DragDropContext>) => {
      drag.end = props.onDragEnd;
      drag.start = props.onDragStart ?? null;
      return <dnd.DragDropContext {...props} />;
    },
  };
});

export function dropTask(id: number, source: string, target: string) {
  const result: DropResult = {
    draggableId: String(id),
    source: { droppableId: source, index: 0 },
    destination: { droppableId: target, index: 0 },
    reason: 'DROP',
    mode: 'FLUID',
    type: 'DEFAULT',
    combine: null,
  };
  act(() => drag.end!(result, { announce: () => undefined }));
}
