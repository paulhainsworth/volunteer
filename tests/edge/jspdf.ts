export class jsPDF {
  internal = { pageSize: { getWidth: () => 792 } };
  lastAutoTable = { finalY: 90 };
  fileId = crypto.randomUUID();
  creationDate = new Date().toISOString();

  setFileId(value: string) { this.fileId = value; }
  setCreationDate(value: string) { this.creationDate = value; }
  setFont() {}
  setFontSize() {}
  setTextColor() {}
  text() {}

  output() {
    return new TextEncoder().encode(`%PDF-fixture ${this.fileId} ${this.creationDate}`).buffer;
  }
}

export default function autoTable() {}
