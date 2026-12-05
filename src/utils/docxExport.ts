import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export interface StudentIdDocxRow {
  fullName: string;
  studentId: string;
}

export interface StudentDirectoryDocxOptions {
  title?: string;
  subtitle?: string;
}

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'D0DCE0' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D0DCE0' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'D0DCE0' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'D0DCE0' },
};

const CELL_MARGINS = {
  top: 100,
  bottom: 100,
  left: 140,
  right: 140,
};

export async function buildStudentDirectoryDocxBytes(
  rows: StudentIdDocxRow[],
  options: StudentDirectoryDocxOptions = {}
): Promise<Uint8Array> {
  const title =
    options.title || 'KVSR Siddhartha College of Pharmaceutical Sciences';
  const subtitle =
    options.subtitle ||
    `Student Name & Student ID Directory · I B.Pharm (${rows.length} Students)`;

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: 10, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: '006A61' },
        borders: CELL_BORDERS,
        margins: CELL_MARGINS,
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: 'S.No',
                bold: true,
                color: 'FFFFFF',
                size: 20,
                font: 'Calibri',
              }),
            ],
          }),
        ],
      }),
      new TableCell({
        width: { size: 62, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: '006A61' },
        borders: CELL_BORDERS,
        margins: CELL_MARGINS,
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'Student Name',
                bold: true,
                color: 'FFFFFF',
                size: 20,
                font: 'Calibri',
              }),
            ],
          }),
        ],
      }),
      new TableCell({
        width: { size: 28, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: '006A61' },
        borders: CELL_BORDERS,
        margins: CELL_MARGINS,
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'Student ID',
                bold: true,
                color: 'FFFFFF',
                size: 20,
                font: 'Calibri',
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const bodyRows = rows.map((row, idx) => {
    const fill = idx % 2 === 1 ? 'F4F8FB' : 'FFFFFF';
    return new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: 10, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: CELL_BORDERS,
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: String(idx + 1),
                  size: 20,
                  color: '41484A',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 62, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: CELL_BORDERS,
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: row.fullName,
                  size: 20,
                  bold: true,
                  color: '00242B',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          width: { size: 28, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: CELL_BORDERS,
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: row.studentId || '—',
                  size: 20,
                  bold: true,
                  color: '006A61',
                  font: 'Consolas',
                }),
              ],
            }),
          ],
        }),
      ],
    });
  });

  const doc = new Document({
    creator: 'KVSR HAPpyLEARN Portal',
    title: 'Student Name & Student ID Directory',
    description: subtitle,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              right: 720,
              bottom: 720,
              left: 720,
            },
          },
        },
        children: [
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: title,
                bold: true,
                size: 32,
                color: '00242B',
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 240 },
            children: [
              new TextRun({
                text: subtitle,
                size: 22,
                color: '41484A',
                font: 'Calibri',
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...bodyRows],
          }),
        ],
      },
    ],
  });

  const ab = await Packer.toArrayBuffer(doc);
  return new Uint8Array(ab);
}

export async function downloadStudentDirectoryDocx(
  filename: string,
  rows: StudentIdDocxRow[],
  options: StudentDirectoryDocxOptions = {}
): Promise<void> {
  const bytes = await buildStudentDirectoryDocxBytes(rows, options);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
