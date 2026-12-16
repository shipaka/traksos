export type HistoryAnalogSelection = { orderId: string; productId: string } | null;

export function isHistoryAnalogOpen(selection: HistoryAnalogSelection, orderId: string, productId: string): boolean {
  return selection !== null && selection.orderId === orderId && selection.productId === productId;
}

export function toggleHistoryAnalog(selection: HistoryAnalogSelection, orderId: string, productId: string): HistoryAnalogSelection {
  return isHistoryAnalogOpen(selection, orderId, productId) ? null : { orderId, productId };
}

export function canOpenHistoryAnalog(canOrder: boolean, status: string): boolean {
  return canOrder && status !== 'cancelled';
}
