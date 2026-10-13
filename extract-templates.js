const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

async function main() {
  console.log('1. Clearing .png files in project root...');
  const rootFiles = fs.readdirSync(__dirname);
  let deletedCount = 0;
  for (const file of rootFiles) {
    if (file.toLowerCase().endsWith('.png')) {
      fs.unlinkSync(path.join(__dirname, file));
      console.log(`   Deleted: ${file}`);
      deletedCount++;
    }
  }
  console.log(`   Total deleted: ${deletedCount} png files.`);

  console.log('2. Extracting Page 2 (Green) and Page 3 (Purple) from original PDF...');
  const pdfPath = path.join(__dirname, 'Certificate - AWS Student Builder Groups Meetup Attendee.pdf');
  const pdfBytes = fs.readFileSync(pdfPath);
  const srcDoc = await PDFDocument.load(pdfBytes);

  const templatesDir = path.join(__dirname, 'templates');
  if (!fs.existsSync(templatesDir)) {
    fs.mkdirSync(templatesDir, { recursive: true });
  }

  // Extract Page 2 (0-indexed: 1) -> Green
  const docGreen = await PDFDocument.create();
  const [copiedPage2] = await docGreen.copyPages(srcDoc, [1]);
  docGreen.addPage(copiedPage2);
  const greenBytes = await docGreen.save();
  const greenPath = path.join(templatesDir, 'cert-green.pdf');
  fs.writeFileSync(greenPath, greenBytes);
  console.log(`   Saved Green Template: ${greenPath}`);

  // Extract Page 3 (0-indexed: 2) -> Purple
  const docPurple = await PDFDocument.create();
  const [copiedPage3] = await docPurple.copyPages(srcDoc, [2]);
  docPurple.addPage(copiedPage3);
  const purpleBytes = await docPurple.save();
  const purplePath = path.join(templatesDir, 'cert-purple.pdf');
  fs.writeFileSync(purplePath, purpleBytes);
  console.log(`   Saved Purple Template: ${purplePath}`);

  console.log('Template extraction complete!');
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
