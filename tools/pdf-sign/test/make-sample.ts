/** Writes a sample form with every kind of field: node tools/pdf-sign/test/make-sample.ts out.pdf */
import { degrees, PDFDocument, PDFName, PDFString, rgb } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const fontPath = createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf');
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const font = await doc.embedFont(readFileSync(fontPath));
const form = doc.getForm();
const page = doc.addPage([595, 842]);
const label = (text: string, x: number, y: number, size = 11) => page.drawText(text, { x, y, size, font });
const box = { borderWidth: 1, borderColor: rgb(0.5, 0.5, 0.5), font };

label('ЗАЯВЛЕНИЕ', 250, 780, 18);
label('Име:', 50, 735);
form.createTextField('име').addToPage(page, { x: 150, y: 728, width: 300, height: 20, ...box });
label('ЕГН:', 50, 700);
const egn = form.createTextField('егн');
egn.setMaxLength(10);
egn.enableCombing();
egn.addToPage(page, { x: 150, y: 693, width: 200, height: 20, ...box });
egn.setFontSize(0);
label('Град:', 50, 665);
const city = form.createDropdown('град');
city.addOptions(['София', 'Пловдив', 'Варна']);
city.addToPage(page, { x: 150, y: 658, width: 150, height: 20, ...box });
label('Пол:           мъж                 жена', 50, 630);
const sex = form.createRadioGroup('пол');
sex.addOptionToPage('m', page, { x: 85, y: 628, width: 13, height: 13 });
sex.addOptionToPage('f', page, { x: 160, y: 628, width: 13, height: 13 });
label('Съгласен съм с условията', 70, 600);
form.createCheckBox('съгласен').addToPage(page, { x: 50, y: 598, width: 13, height: 13 });
label('Бележки:', 50, 570);
const notes = form.createTextField('бележки');
notes.enableMultiline();
notes.addToPage(page, { x: 150, y: 500, width: 300, height: 80, ...box });
notes.setFontSize(0); // Automatic, as most form editors write it.
label('Номер (не се променя):', 50, 470);
const number = form.createTextField('номер');
number.setText('БГ-2026-001');
number.addToPage(page, { x: 200, y: 463, width: 150, height: 20, ...box });
number.updateAppearances(font);
number.enableReadOnly();
label('Подпис:', 50, 420);
const widget = doc.context.obj({
  Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [150, 400, 330, 450], F: 4, P: page.ref,
});
widget.set(PDFName.of('T'), PDFString.of('sig'));
const ref = doc.context.register(widget);
page.node.addAnnot(ref);
form.acroForm.addField(ref);
label('Извън полетата: ______________________', 50, 350);

const turned = doc.addPage([842, 595]);
turned.setRotation(degrees(90));
turned.drawText('Завъртяна страница: ________________', { x: 560, y: 60, size: 14, font, rotate: degrees(90) });

writeFileSync(process.argv[2]!, await doc.save({ updateFieldAppearances: false }));
