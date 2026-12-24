/**
 * All positions are in "view space": PDF points, origin at the top left of the
 * page as the reader sees it (after rotation and cropping), y pointing down.
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Matrix = [number, number, number, number, number, number];

export interface PageInfo {
  width: number;
  height: number;
  /** PDF user space → view space. */
  transform: Matrix;
}

interface WidgetBase {
  /** The pdf.js annotation id: the object number, e.g. "12R". */
  id: string;
  /** Fully qualified field name. Several widgets can share one field. */
  field: string;
  label: string;
  page: number;
  rect: Rect;
  readOnly: boolean;
}

export interface TextWidget extends WidgetBase {
  kind: 'text';
  multiline: boolean;
  /** 0 = unlimited. */
  maxLength: number;
  comb: boolean;
  /** 0 = automatic. */
  fontSize: number;
  align: 'left' | 'center' | 'right';
}

export interface ButtonWidget extends WidgetBase {
  kind: 'checkbox' | 'radio';
  /** Checkboxes in one field that share this value switch together. */
  onValue: string;
}

export interface ChoiceWidget extends WidgetBase {
  kind: 'choice';
  multiple: boolean;
  options: { value: string; label: string }[];
}

export interface SignatureWidget extends WidgetBase {
  kind: 'signature';
}

export type Widget = TextWidget | ButtonWidget | ChoiceWidget | SignatureWidget;

/**
 * Text: the text. Choice: the chosen option values.
 * Checkbox and radio: the id of the widget that is on, or '' for none.
 */
export type FieldValue = string | string[];
export type FieldValues = Readonly<Record<string, FieldValue>>;

interface ItemBase {
  id: string;
  page: number;
  x: number;
  y: number;
}

export interface TextItem extends ItemBase {
  kind: 'text';
  text: string;
  size: number;
}

export interface MarkItem extends ItemBase {
  kind: 'mark';
  mark: 'check' | 'cross';
  size: number;
}

export interface ImageItem extends ItemBase {
  kind: 'image';
  /** PNG data URL. */
  src: string;
  width: number;
  height: number;
}

/** Something the user placed on a page, as opposed to a field of the form. */
export type Item = TextItem | MarkItem | ImageItem;
