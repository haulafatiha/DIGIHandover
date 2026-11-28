import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { API_URL } from '../config';
import { buildCreateSosPayload } from './sosHelper';

const extractSosError = (error, fallbackMessage) => {
  if (error?.response?.data?.error) {
    return error.response.data.error;
  }
  if (error?.friendlyMessage) {
    return error.friendlyMessage;
  }
  if (error?.message) {
    return error.message;
  }
  return fallbackMessage;
};

const createSosApiError = (error, fallbackMessage) => {
  const err = new Error(extractSosError(error, fallbackMessage));
  if (error?.response?.status) {
    err.status = error.response.status;
  }
  return err;
};

const getAuthHeaders = async () => {
  const token = await AsyncStorage.getItem('token');
  if (!token) {
    throw new Error('Sesi login tidak ditemukan. Silakan login kembali.');
  }
  return { Authorization: `Bearer ${token}` };
};

export const createSos = async (rawInput = {}) => {
  const headers = await getAuthHeaders();
  const payload = buildCreateSosPayload(rawInput);

  try {
    const response = await axios.post(`${API_URL}/api/sos`, payload, { headers });
    return response.data;
  } catch (error) {
    throw createSosApiError(error, 'Gagal mengirim laporan SOS. Silakan coba lagi.');
  }
};

export const getMySos = async (status = null) => {
  const headers = await getAuthHeaders();
  const params = {};
  if (status && status !== 'ALL') {
    params.status = status;
  }

  try {
    const response = await axios.get(`${API_URL}/api/sos/my`, { headers, params });
    return Array.isArray(response.data?.data) ? response.data.data : [];
  } catch (error) {
    throw createSosApiError(error, 'Gagal memuat riwayat SOS.');
  }
};

export const getSosSummary = async () => {
  const headers = await getAuthHeaders();
  try {
    const response = await axios.get(`${API_URL}/api/sos/summary`, { headers });
    return response.data?.summary || { active: 0, responding: 0, resolved: 0, openTotal: 0 };
  } catch (error) {
    throw createSosApiError(error, 'Gagal memuat ringkasan SOS.');
  }
};

export const getSosList = async ({ status = 'ALL', search = '', page = 1, limit = 20 } = {}) => {
  const headers = await getAuthHeaders();
  const params = { page, limit };
  if (status && status !== 'ALL') {
    params.status = status;
  }
  if (search && String(search).trim()) {
    params.search = String(search).trim();
  }

  try {
    const response = await axios.get(`${API_URL}/api/sos`, { headers, params });
    return {
      data: Array.isArray(response.data?.data) ? response.data.data : [],
      pagination: response.data?.pagination || { page, limit, total: 0, totalPages: 1 },
    };
  } catch (error) {
    throw createSosApiError(error, 'Gagal memuat daftar SOS.');
  }
};

export const getSosDetail = async (id) => {
  const headers = await getAuthHeaders();
  try {
    const response = await axios.get(`${API_URL}/api/sos/${id}`, { headers });
    return response.data?.sos || null;
  } catch (error) {
    throw createSosApiError(error, 'Gagal memuat detail laporan SOS.');
  }
};

export const acknowledgeSos = async (id) => {
  const headers = await getAuthHeaders();
  try {
    const response = await axios.put(`${API_URL}/api/sos/${id}/acknowledge`, {}, { headers });
    return response.data?.sos || null;
  } catch (error) {
    throw createSosApiError(error, 'Gagal menangani laporan SOS.');
  }
};

export const resolveSos = async (id, resolutionNotes = null) => {
  const headers = await getAuthHeaders();
  const body = {};
  if (typeof resolutionNotes === 'string' && resolutionNotes.trim()) {
    body.resolutionNotes = resolutionNotes.trim();
  }

  try {
    const response = await axios.put(`${API_URL}/api/sos/${id}/resolve`, body, { headers });
    return response.data?.sos || null;
  } catch (error) {
    throw createSosApiError(error, 'Gagal menyelesaikan laporan SOS.');
  }
};

export const uploadSosAttachments = async (sosId, photos = []) => {
  if (!sosId) throw new Error('ID laporan SOS tidak ditemukan.');
  if (!Array.isArray(photos) || photos.length === 0) return { success: true, attachments: [] };

  const headers = await getAuthHeaders();
  const formData = new FormData();

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const fileName = photo.fileName || photo.name || `photo_${Date.now()}_${i + 1}.jpg`;
    const mimeType = photo.mimeType || photo.type || 'image/jpeg';

    if (Platform.OS === 'web') {
      if (typeof Blob !== 'undefined' && photo.file instanceof Blob) {
        formData.append('photos', photo.file, fileName);
      } else if (photo.uri) {
        const res = await fetch(photo.uri);
        const blob = await res.blob();
        formData.append('photos', blob, fileName);
      }
    } else {
      formData.append('photos', {
        uri: photo.uri,
        name: fileName,
        type: mimeType,
      });
    }
  }

  try {
    const response = await axios.post(`${API_URL}/api/sos/${sosId}/attachments`, formData, {
      headers: {
        ...headers,
        ...(Platform.OS !== 'web' ? { 'Content-Type': 'multipart/form-data' } : {}),
      },
      transformRequest: Platform.OS === 'web' ? (data) => data : undefined,
    });
    return response.data;
  } catch (error) {
    throw createSosApiError(error, 'Gagal mengunggah foto lampiran SOS.');
  }
};

export const createSosWithAttachments = async (rawInput = {}, photos = []) => {
  const sosResult = await createSos(rawInput);
  const createdSos = sosResult?.sos;

  if (!createdSos || !createdSos.id) {
    throw new Error('Gagal membuat laporan SOS utama.');
  }

  if (!Array.isArray(photos) || photos.length === 0) {
    return {
      success: true,
      sos: createdSos,
      attachments: [],
      warning: null,
    };
  }

  try {
    const uploadResult = await uploadSosAttachments(createdSos.id, photos);
    return {
      success: true,
      sos: {
        ...createdSos,
        attachments: uploadResult.attachments || [],
      },
      attachments: uploadResult.attachments || [],
      warning: null,
    };
  } catch (uploadError) {
    console.warn('Gagal mengunggah lampiran foto SOS (non-fatal):', uploadError);
    return {
      success: true,
      sos: createdSos,
      attachments: [],
      warning: `Laporan SOS (${createdSos.sosNo || createdSos.id}) berhasil dikirim, tetapi foto lampiran gagal terunggah: ${uploadError.message}`,
    };
  }
};
