/**
 * PDF download of the report pages (ADR-048): every `.mr-page` is rendered by the browser (html2canvas, so any team /
 * player name and font prints as on screen) and placed on one A4 page of a jsPDF document. Both libraries are loaded
 * only when the user downloads.
 */
export async function downloadReportPdf(pages: HTMLElement[], fileName: string): Promise<void> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  // Logos and signatures (ADR-049) load on their own: wait for those still loading so they are captured.
  const images = pages.flatMap((p) => Array.from(p.querySelectorAll('img')));
  await Promise.all(images.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));

  for (const [index, page] of pages.entries()) {
    const canvas = await html2canvas(page, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      // Pages below the fold are captured shifted without the current scroll; the screen drop shadow tints the page.
      scrollX: -window.scrollX,
      scrollY: -window.scrollY,
      onclone: (doc) => doc.querySelectorAll<HTMLElement>('.mr-page').forEach((p) => (p.style.boxShadow = 'none')),
    });
    const image = canvas.toDataURL('image/jpeg', 0.92);
    // Fit the page into A4 (a long text block may make it slightly taller): keep the ratio, top-centred.
    const ratio = Math.min(pageW / canvas.width, pageH / canvas.height);
    const w = canvas.width * ratio;
    const h = canvas.height * ratio;
    if (index > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(image, 'JPEG', (pageW - w) / 2, 0, w, h);
  }
  pdf.setProperties({ title: fileName.replace(/\.pdf$/i, ''), creator: 'AMOS' });
  pdf.save(fileName);
}
