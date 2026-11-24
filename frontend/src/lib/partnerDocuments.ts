import { api, withAuth } from '@/lib/api';

export const fetchPartnerDocument = async (partnerId: string, documentId: string, token: string) => {
  const response = await api.get(
    `/partner-documents/${encodeURIComponent(partnerId)}/${encodeURIComponent(documentId)}`,
    { ...withAuth(token), responseType: 'blob' },
  );
  return response.data as Blob;
};

export const downloadBlob = (blob: Blob, filename: string) => {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'partner-document';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
};
