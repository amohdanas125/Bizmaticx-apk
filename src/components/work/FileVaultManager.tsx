'use client';

import { useState } from 'react';
import { Download, ExternalLink, FileUp, Folder, Lock } from 'lucide-react';
import type { Role } from '@/modules/identity-access/types';
import {
  FILE_FOLDERS,
  FILE_VISIBILITIES,
  type FileFolder,
  type FileVisibility,
} from '@/modules/work-storage/types';
import {
  FOLDER_LABELS,
  formatBytes,
  performAssetUpload,
  type SerializedClientFile,
  type SerializedProject,
} from './work-labels';

interface ClientOption {
  id: string;
  businessName: string;
}

export function FileVaultManager({
  initialFiles,
  clients,
  projects,
  currentUserRole,
}: {
  initialFiles: SerializedClientFile[];
  clients: ClientOption[];
  projects: SerializedProject[];
  currentUserRole: Role;
}) {
  const isAdmin = currentUserRole === 'super_admin' || currentUserRole === 'admin_manager';

  const [filesList, setFilesList] = useState<SerializedClientFile[]>(initialFiles);
  const [filterClientId, setFilterClientId] = useState('');
  const [filterFolder, setFilterFolder] = useState<'' | FileFolder>('');

  const [uploadClientId, setUploadClientId] = useState(clients[0]?.id ?? '');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [uploadFolder, setUploadFolder] = useState<FileFolder>('brand_assets');
  const [uploadVisibility, setUploadVisibility] = useState<FileVisibility>('client_visible');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const clientProjects = projects.filter((p) => p.clientId === uploadClientId);

  const visibleFiles = filesList.filter((f) => {
    if (filterClientId && f.clientId !== filterClientId) return false;
    if (filterFolder && f.folder !== filterFolder) return false;
    return true;
  });

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile || !uploadClientId) return;
    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const uploaded = await performAssetUpload({
        file: selectedFile,
        clientId: uploadClientId,
        projectId: uploadProjectId || null,
        folder: uploadFolder,
        visibility: uploadVisibility,
      });
      setFilesList((prev) => [uploaded, ...prev]);
      setSelectedFile(null);
      setSuccessMsg(`Uploaded ${uploaded.filename} into ${FOLDER_LABELS[uploaded.folder]}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMsg}
        </div>
      )}

      {isAdmin && (
        <form
          onSubmit={handleUpload}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-sky-600" />
              <h2 className="font-semibold text-slate-900">Upload Client Asset or Deliverable</h2>
            </div>
            <span className="text-[11px] text-slate-500">
              Backblaze B2 direct upload (up to 500 MB video / 50 MB assets)
            </span>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
            <select
              required
              value={uploadClientId}
              onChange={(e) => {
                setUploadClientId(e.target.value);
                setUploadProjectId('');
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Folder</label>
            <select
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value as FileFolder)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {FILE_FOLDERS.map((folder) => (
                <option key={folder} value={folder}>
                  {FOLDER_LABELS[folder]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Visibility</label>
            <select
              value={uploadVisibility}
              onChange={(e) => setUploadVisibility(e.target.value as FileVisibility)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {FILE_VISIBILITIES.map((vis) => (
                <option key={vis} value={vis}>
                  {vis === 'client_visible' ? 'Client Visible' : 'Internal Only'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Project (Optional)
            </label>
            <select
              value={uploadProjectId}
              onChange={(e) => setUploadProjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">General Client File</option>
              {clientProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Select File (MP4, MOV, WebM, JPEG, PNG, WebP, PDF, ZIP)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="file"
                required
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={uploading || !selectedFile || clients.length === 0}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {uploading ? 'Uploading...' : 'Upload'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setFilterFolder('')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              filterFolder === ''
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Folders ({filesList.length})
          </button>
          {FILE_FOLDERS.map((folder) => (
            <button
              key={folder}
              type="button"
              onClick={() => setFilterFolder(folder)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                filterFolder === folder
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              {FOLDER_LABELS[folder]}
            </button>
          ))}
        </div>

        <select
          value={filterClientId}
          onChange={(e) => setFilterClientId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none"
        >
          <option value="">All Clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.businessName}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">File Name</th>
                <th className="px-4 py-3">Client & Folder</th>
                <th className="px-4 py-3">Visibility</th>
                <th className="px-4 py-3">Size & Uploader</th>
                <th className="px-4 py-3">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleFiles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    No files match this filter.
                  </td>
                </tr>
              ) : (
                visibleFiles.map((file) => (
                  <tr key={file.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{file.filename}</div>
                      <div className="text-[11px] font-normal text-slate-400">{file.mimeType}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{file.clientName}</div>
                      <div className="text-[11px] text-slate-500">{FOLDER_LABELS[file.folder]}</div>
                    </td>
                    <td className="px-4 py-3">
                      {file.visibility === 'internal_only' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          <Lock className="h-3 w-3" />
                          Internal Only
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                          Client Visible
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{formatBytes(file.sizeBytes)}</div>
                      <div className="text-[11px] text-slate-400">By {file.uploadedByName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <a
                          href={`/api/files/${file.id}/download`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open
                        </a>
                        <a
                          href={`/api/files/${file.id}/download?download=1`}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
