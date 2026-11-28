import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { API_URL } from '../config';

async function authHeaders() {
  const token = await AsyncStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchCategories() {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/categories`, { headers });
  return res.data.categories || [];
}

export async function createCategory(payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/categories`, payload, { headers });
  return res.data.category;
}

export async function fetchActiveChecklist({ vehicleType = '', processType = 'ALL' } = {}) {
  const headers = await authHeaders();
  const params = new URLSearchParams();
  if (vehicleType) params.set('vehicleType', vehicleType);
  if (processType) params.set('processType', processType);
  const res = await axios.get(`${API_URL}/api/diis/checklists/active?${params.toString()}`, { headers });
  return res.data.version;
}

export async function fetchChecklistVersions(templateId = '') {
  const headers = await authHeaders();
  const url = templateId
    ? `${API_URL}/api/diis/checklists/versions?templateId=${encodeURIComponent(templateId)}`
    : `${API_URL}/api/diis/checklists/versions`;
  const res = await axios.get(url, { headers });
  return res.data.versions || [];
}

export async function fetchChecklistVersionDetail(versionId) {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/checklists/versions/${versionId}`, { headers });
  return res.data.version;
}

export async function createDraftFromVersion(versionId, payload = {}) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/checklists/versions/${versionId}/draft`, payload, { headers });
  return res.data.version;
}

export async function publishChecklistVersion(versionId) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/checklists/versions/${versionId}/publish`, {}, { headers });
  return res.data.version;
}

export async function createItemInDraft(versionId, payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/checklists/versions/${versionId}/items`, payload, { headers });
  return res.data.item;
}

export async function updateItemInDraft(itemVersionId, payload) {
  const headers = await authHeaders();
  const res = await axios.put(`${API_URL}/api/diis/checklists/items/${itemVersionId}`, payload, { headers });
  return res.data.item;
}

export async function deleteItemInDraft(itemVersionId) {
  const headers = await authHeaders();
  const res = await axios.delete(`${API_URL}/api/diis/checklists/items/${itemVersionId}`, { headers });
  return res.data;
}

export async function createCriterion(itemVersionId, payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/items/${itemVersionId}/criteria`, payload, { headers });
  return res.data.criterion;
}

export async function deleteCriterion(criterionId) {
  const headers = await authHeaders();
  const res = await axios.delete(`${API_URL}/api/diis/criteria/${criterionId}`, { headers });
  return res.data;
}

export async function createPhotoRequirement(itemVersionId, payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/items/${itemVersionId}/photo-requirements`, payload, { headers });
  return res.data.requirement;
}

export async function deletePhotoRequirement(reqId) {
  const headers = await authHeaders();
  const res = await axios.delete(`${API_URL}/api/diis/photo-requirements/${reqId}`, { headers });
  return res.data;
}

export async function generateSmartChecklistDraft(payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/smart-generator`, payload, { headers });
  return res.data;
}

export async function createInspectionSession(payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/sessions`, payload, { headers });
  return res.data.session;
}

export async function fetchInspectionSession(sessionId) {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/sessions/${sessionId}`, { headers });
  return res.data.session;
}

export async function updateSessionItemState(sessionId, itemVersionId, payload) {
  const headers = await authHeaders();
  const res = await axios.put(`${API_URL}/api/diis/sessions/${sessionId}/items/${itemVersionId}`, payload, { headers });
  return res.data.session;
}

async function appendPhotoToFormData(formData, photo) {
  const fileName = photo.fileName || `diis_ev_${Date.now()}.jpg`;
  const mimeType = photo.mimeType || 'image/jpeg';

  if (Platform.OS === 'web') {
    const res = await fetch(photo.uri);
    const blob = await res.blob();
    formData.append('photo', blob, fileName);
  } else {
    formData.append('photo', { uri: photo.uri, name: fileName, type: mimeType });
  }
}

export async function uploadSessionEvidence(sessionId, { itemVersionId, photoRequirementId, angle, partName, gpsLat, gpsLng, gpsAddress, captureTimestamp, photo }) {
  const headers = await authHeaders();
  const formData = new FormData();
  formData.append('itemVersionId', itemVersionId);
  if (photoRequirementId) formData.append('photoRequirementId', photoRequirementId);
  if (angle) formData.append('angle', angle);
  if (partName) formData.append('partName', partName);
  if (gpsLat !== undefined && gpsLat !== null) formData.append('gpsLat', String(gpsLat));
  if (gpsLng !== undefined && gpsLng !== null) formData.append('gpsLng', String(gpsLng));
  if (gpsAddress) formData.append('gpsAddress', gpsAddress);
  if (captureTimestamp) formData.append('captureTimestamp', captureTimestamp);
  await appendPhotoToFormData(formData, photo);

  const res = await axios.post(`${API_URL}/api/diis/sessions/${sessionId}/evidences`, formData, {
    headers: { ...headers, 'Content-Type': 'multipart/form-data' },
    timeout: 60000
  });
  return res.data.evidence;
}

export async function retakeEvidence(evidenceId, { gpsLat, gpsLng, gpsAddress, captureTimestamp, photo }) {
  const headers = await authHeaders();
  const formData = new FormData();
  if (gpsLat !== undefined && gpsLat !== null) formData.append('gpsLat', String(gpsLat));
  if (gpsLng !== undefined && gpsLng !== null) formData.append('gpsLng', String(gpsLng));
  if (gpsAddress) formData.append('gpsAddress', gpsAddress);
  if (captureTimestamp) formData.append('captureTimestamp', captureTimestamp);
  await appendPhotoToFormData(formData, photo);

  const res = await axios.post(`${API_URL}/api/diis/evidences/${evidenceId}/retake`, formData, {
    headers: { ...headers, 'Content-Type': 'multipart/form-data' },
    timeout: 60000
  });
  return res.data.evidence;
}

export async function retryEvidenceValidation(evidenceId) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/evidences/${evidenceId}/retry-validation`, {}, { headers });
  return res.data.evidence;
}

export async function fetchEvidenceStatus(evidenceId) {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/evidences/${evidenceId}/status`, { headers });
  return res.data;
}

export async function finalizeInspectionSession(sessionId, payload) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/sessions/${sessionId}/finalize`, payload, { headers, timeout: 60000 });
  return res.data;
}

export async function fetchProviderStatus() {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/provider/status`, { headers });
  return res.data.provider;
}

export async function fetchDiisAnalytics({ days = 30, noPolisi = '' } = {}) {
  const headers = await authHeaders();
  const params = new URLSearchParams({ days: String(days) });
  if (noPolisi) params.set('noPolisi', noPolisi);
  const res = await axios.get(`${API_URL}/api/diis/analytics?${params.toString()}`, { headers });
  return res.data.analytics;
}

export async function compareBeforeAfter(beforeEvidenceId, afterEvidenceId) {
  const headers = await authHeaders();
  const res = await axios.post(`${API_URL}/api/diis/comparisons`, { beforeEvidenceId, afterEvidenceId }, { headers, timeout: 45000 });
  return res.data.comparison;
}

export async function fetchVehicleComparisons(noPolisi) {
  const headers = await authHeaders();
  const res = await axios.get(`${API_URL}/api/diis/vehicles/${encodeURIComponent(noPolisi)}/comparisons`, { headers });
  return res.data.comparisons || [];
}
