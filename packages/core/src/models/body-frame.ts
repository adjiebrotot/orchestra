/** Design 4.5, 4.7. */
export type Stance =
  | {
      readonly kind: 'seated';
      /** In meters above the floor. */
      readonly seatHeight: number;
    }
  | {
      readonly kind: 'standing';
    };

export function seated(seatHeight: number): Stance {
  return { kind: 'seated', seatHeight };
}
