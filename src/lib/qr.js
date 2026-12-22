import QRCode from 'qrcode';

export async function generateQrSvg(text, width = 160) {
  return QRCode.toString(text, {
    type: 'svg',
    width,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
