import type { PageRef } from '@jackofsome/pdf';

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
  /** Which object of the file it is: another reader writes the file, and has to find the same pages. */
  ref: PageRef;
}

interface WidgetBase {
  /** The pdf.js annotation id: the object number, e.g. "12R". */
  id: string;
  /**
   * What the value is kept under: the full name of the field, or a key of its own if another field has that name too. Several
   * widgets can share one field.
   */
  field: string;
  label: string;
  page: number;
  rect: Rect;
  /** By how many degrees what is written in it is turned clockwise, as the page is seen: 0, 90, 180 or 270. */
  turn: number;
  readOnly: boolean;
  /** The form has a script that works it out. */
  isTotal?: true;
  /** Nobody can see it. Only among those that scripts alone can fill in. */
  isHidden?: true;
}

export interface Option {
  /** What the file has for it. */
  value: string;
  label: string;
}

export interface TextWidget extends WidgetBase {
  kind: 'text';
  /** What there is to choose from, if this is a list that takes other texts too. */
  options?: Option[];
  /** The way it is read, which is on its side if the file turns it, and in the points of its own page. */
  width: number;
  height: number;
  /** What its frame takes from it on each side. */
  inset: number;
  /** How large such a point is shown. It is 1, but for a page that is too large for the usual ones. */
  unit: number;
  multiline: boolean;
  /** 0 = unlimited. */
  maxLength: number;
  comb: boolean;
  /** 0 = automatic. */
  fontSize: number;
  align: 'left' | 'center' | 'right';
  /** How the file shows what it holds, if the form has a script that writes it in a way of its own, such as `1,234.50` for `1234.5`. */
  look?: string;
}

export interface ButtonWidget extends WidgetBase {
  kind: 'checkbox' | 'radio';
  /** What it stands for when it is on. */
  onValue: string;
  /** Whether it is on and off together with the ones in its field that stand for the same. Checkboxes always are, radio buttons if the form says so. */
  inUnison: boolean;
  /** pdf.js says that it is on. It can say so of several, of which only one is. See `findOn()`. */
  isHeld?: true;
}

export interface ChoiceWidget extends WidgetBase {
  kind: 'choice';
  /** The options stand one below the other. A dropdown shows only the one that is chosen. */
  list: boolean;
  multiple: boolean;
  options: Option[];
}

export interface SignatureWidget extends WidgetBase {
  kind: 'signature';
}

/**
 * A field for a password. Nothing can be written into it here, as the file would hold it for everyone to read. And what the
 * file already has in it is not handed on.
 */
export interface PasswordWidget extends WidgetBase {
  kind: 'password';
  /** Whether the file has something in it. */
  isFilled: boolean;
}

export type Widget = TextWidget | ButtonWidget | ChoiceWidget | SignatureWidget | PasswordWidget;

/**
 * Text: the text, which is the label of an option if one is chosen. Choice: the values of the chosen options.
 * Checkbox and radio: the id of the widget that is on, or '' for none.
 */
export type FieldValue = string | string[];
export type FieldValues = Readonly<Record<string, FieldValue>>;

/** What a field shows in the file as it came, also one that cannot be seen or filled in. */
export interface WrittenField {
  /** The same as those of a widget. */
  id: string;
  field: string;
  texts: string[];
  /** Whether the file itself has the drawing of it. Known only of text fields. */
  drawn?: boolean;
  /** It is filled in only in the other form that the file has. See `keepFilledIn()`. */
  isOnlyInXfa?: boolean;
}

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
  /** How wide its lines can be: one that has no room goes on in the next. Without this, they are as wide as the page lets them. */
  room?: number;
  /**
   * How near it may come to the lower edge of the sheet and to the one where its lines end, if a person has moved it nearer
   * than the tool would.
   */
  margin?: number;
  /**
   * Where it begins as long as it is read from the right: it grows to the left from there, and `x` says nothing. Without
   * this it begins at `x` like any other. It is known before the first letter is, which settles the direction.
   */
  right?: number;
  /** It stands on a line of a form that is read from the right. So is a number on it then, or a date, which have no letters to say so. */
  isOnLineFromRight?: boolean;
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
  /** What it takes up on the page, which is on its side if it is turned by a quarter. */
  width: number;
  height: number;
  /** By how many degrees it is turned clockwise, as the page is seen: 90, 180 or 270. Without this it is upright. */
  turn?: number;
}

/** Something the user placed on a page, as opposed to a field of the form. */
export type Item = TextItem | MarkItem | ImageItem;
