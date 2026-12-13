import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { classroomsApi, Classroom } from "@/api/classrooms";
import { notesApi } from "@/api/notes";
import { ClassNote } from "@satark/shared-types";
import { DocumentPreviewModal } from "@/components/notes/DocumentPreviewModal";
import {
  BookMarked,
  Plus,
  Search,
  Upload,
  Eye,
  Edit3,
  Trash2,
  Download,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  FileCode,
  Calendar,
  Loader2,
  X,
  CheckCircle2,
  EyeOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

const CATEGORIES = ["All", "Lecture Notes", "Syllabus", "Reference", "Assignment", "Worksheet", "Cheatsheet"];

export const TeacherNotes: React.FC = () => {
  const navigate = useNavigate();
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [notes, setNotes] = useState<ClassNote[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [selectedSubject, setSelectedSubject] = useState<string>("All");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [previewNote, setPreviewNote] = useState<ClassNote | null>(null);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [targetClassroomId, setTargetClassroomId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [category, setCategory] = useState("Lecture Notes");
  const [isPublished, setIsPublished] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Edit modal
  const [editNote, setEditNote] = useState<ClassNote | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editCategory, setEditCategory] = useState("Lecture Notes");
  const [editPublished, setEditPublished] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation modal
  const [noteToDelete, setNoteToDelete] = useState<ClassNote | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [clsList, notesList] = await Promise.all([
        classroomsApi.list().catch(() => [] as Classroom[]),
        notesApi
          .listAllTeacherNotes({
            classroom_id: selectedClassId !== "all" ? selectedClassId : undefined,
            subject: selectedSubject !== "All" ? selectedSubject : undefined,
            category: selectedCategory !== "All" ? selectedCategory : undefined,
            search: searchQuery.trim() || undefined,
          })
          .catch(() => [] as ClassNote[]),
      ]);
      const validCls = Array.isArray(clsList) ? clsList : [];
      setClassrooms(validCls);
      if (validCls.length > 0 && !targetClassroomId) {
        setTargetClassroomId(validCls[0].id);
        setSubject((prev) => prev || validCls[0].subject_code || "");
      }
      setNotes(Array.isArray(notesList) ? notesList : []);
    } catch {
      toast.error("Failed to load study materials");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [selectedClassId, selectedSubject, selectedCategory]);

  const availableSubjects = Array.from(
    new Set(
      notes
        .map((n) => n.subject || "")
        .concat(classrooms.map((c) => c.subject_code || ""))
        .filter((s) => s.trim().length > 0)
    )
  ).sort();

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getFileBadge = (ext: string) => {
    const cleanExt = ext.toLowerCase();
    if (cleanExt === ".pdf") return { icon: FileText, bg: "bg-rose-50 text-rose-700 border-rose-200", label: "PDF" };
    if ([".doc", ".docx"].includes(cleanExt)) return { icon: FileText, bg: "bg-blue-50 text-blue-700 border-blue-200", label: cleanExt.replace(".", "").toUpperCase() };
    if ([".ppt", ".pptx"].includes(cleanExt)) return { icon: FileSpreadsheet, bg: "bg-orange-50 text-orange-700 border-orange-200", label: cleanExt.replace(".", "").toUpperCase() };
    if (cleanExt === ".txt") return { icon: FileCode, bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "TXT" };
    if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(cleanExt)) return { icon: ImageIcon, bg: "bg-purple-50 text-purple-700 border-purple-200", label: "IMG" };
    return { icon: FileText, bg: "bg-stone-100 text-stone-700 border-stone-200", label: "FILE" };
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetClassroomId) {
      toast.error("Please select a target class first");
      return;
    }
    if (!selectedFile || !title.trim()) {
      toast.error("Please choose a file and enter a title");
      return;
    }
    setUploading(true);
    try {
      await notesApi.uploadNote(targetClassroomId, {
        title: title.trim(),
        description: description.trim() || undefined,
        subject: subject.trim() || undefined,
        topic: topic.trim() || undefined,
        category,
        is_published: isPublished,
        file: selectedFile,
      });
      toast.success("Study material uploaded successfully!");
      setUploadOpen(false);
      setTitle("");
      setDescription("");
      setTopic("");
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editNote) return;
    setSavingEdit(true);
    try {
      const updated = await notesApi.updateNote(editNote.id, {
        title: editTitle.trim(),
        description: editDescription.trim() || undefined,
        subject: editSubject.trim() || undefined,
        topic: editTopic.trim() || undefined,
        category: editCategory,
        is_published: editPublished,
      });
      setNotes((prev) => prev.map((n) => (n.id === editNote.id ? updated : n)));
      toast.success("Study material updated");
      setEditNote(null);
    } catch (err: any) {
      toast.error(err?.message || "Update failed");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!noteToDelete) return;
    setDeleting(true);
    try {
      await notesApi.deleteNote(noteToDelete.id);
      setNotes((prev) => prev.filter((n) => n.id !== noteToDelete.id));
      toast.success("Study material deleted");
      setNoteToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <BookMarked className="w-6 h-6 text-[#16A34A]" />
            Study Materials &amp; Upload Notes
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Upload PDF, Word, PowerPoint, and image study materials for your classroom cohorts.
          </p>
        </div>

        <Button
          onClick={() => setUploadOpen(true)}
          disabled={classrooms.length === 0}
          className="bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs rounded-xl h-9 px-4 gap-1.5 shadow-xs"
        >
          <Plus className="w-4 h-4" /> Upload Notes
        </Button>
      </div>

      {classrooms.length === 0 && !loading && (
        <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-4">
          <div className="text-xs text-amber-900">
            <p className="font-bold">Create a classroom cohort before uploading notes</p>
            <p className="text-amber-700 mt-0.5">Study materials are scoped to students enrolled in your classrooms.</p>
          </div>
          <Button size="sm" onClick={() => navigate("/classrooms")} className="bg-amber-600 hover:bg-amber-700 text-white text-xs rounded-xl">
            Go to Classrooms
          </Button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-stone-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadAll();
            }}
            className="relative flex-1 max-w-sm"
          >
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <Input
              placeholder="Search title, topic, or filename..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-8 h-9 rounded-xl text-xs border-stone-200"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setTimeout(loadAll, 0);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            aria-label="Filter by classroom"
            className="h-9 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-slate-800"
          >
            <option value="all">All Classrooms ({classrooms.length})</option>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.join_code})
              </option>
            ))}
          </select>

          <select
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            aria-label="Filter by subject"
            className="h-9 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold text-slate-800"
          >
            <option value="All">All Subjects</option>
            {availableSubjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                selectedCategory === cat
                  ? "bg-[#16A34A] text-white"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Notes Grid */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-[#16A34A]" />
          <p className="text-xs text-stone-500">Loading study materials...</p>
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-3xl bg-white border border-stone-200/80 p-12 text-center space-y-2">
          <BookMarked className="w-10 h-10 text-stone-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No Study Materials Uploaded Yet</h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            Click Upload Notes to share PDFs, Word docs, slides, or images with students in a class.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {notes.map((note) => {
            const badge = getFileBadge(note.file_extension);
            const Icon = badge.icon;
            return (
              <div
                key={note.id}
                className="rounded-2xl bg-white border border-stone-200/80 p-5 shadow-xs flex flex-col justify-between gap-4 hover:shadow-md transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-100">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${badge.bg}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${badge.bg}`}>
                            {badge.label}
                          </span>
                          <Badge variant="outline" className="text-[10px] font-semibold">
                            {note.category}
                          </Badge>
                          {note.is_published ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                              <CheckCircle2 className="w-3 h-3" /> Published
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-stone-400">
                              <EyeOff className="w-3 h-3" /> Draft
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-stone-400 font-mono mt-0.5 truncate">
                          {note.original_filename} • {formatFileSize(note.file_size_bytes)}
                        </p>
                      </div>
                    </div>
                    {note.classroom_title && (
                      <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold shrink-0">
                        {note.classroom_title}
                      </Badge>
                    )}
                  </div>

                  <div>
                    <h3 className="font-bold text-sm text-slate-900 line-clamp-1">{note.title}</h3>
                    {(note.subject || note.topic) && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-1">
                        {note.subject && (
                          <span className="text-[10px] font-semibold bg-stone-100 text-slate-700 px-2 py-0.5 rounded">
                            {note.subject}
                          </span>
                        )}
                        {note.topic && (
                          <span className="text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded">
                            Topic: {note.topic}
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-stone-500 mt-1 line-clamp-2">
                      {note.description || "Shared study resource for enrolled students."}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-stone-100 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-400 font-mono">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {new Date(note.created_at).toLocaleDateString()}
                    </span>
                    <span>{note.download_count} downloads</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewNote(note)}
                      className="flex-1 h-8 rounded-xl text-xs gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => notesApi.downloadNoteBlob(note.id, note.original_filename)}
                      className="h-8 px-2.5 rounded-xl text-xs"
                      title="Download"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditNote(note);
                        setEditTitle(note.title);
                        setEditDescription(note.description || "");
                        setEditSubject(note.subject || "");
                        setEditTopic(note.topic || "");
                        setEditCategory(note.category);
                        setEditPublished(note.is_published);
                      }}
                      className="h-8 px-2.5 rounded-xl text-xs"
                      title="Edit details"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setNoteToDelete(note)}
                      className="h-8 px-2.5 rounded-xl text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      title="Delete note"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-lg rounded-3xl bg-white max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold">
              <Upload className="w-4 h-4 text-[#16A34A]" /> Upload Study Material
            </DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              Select the target classroom, attach your PDF, Word, PowerPoint, or image file, and add metadata.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadSubmit} className="space-y-3.5 pt-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Target Classroom *</label>
              <select
                value={targetClassroomId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setTargetClassroomId(cid);
                  const matched = classrooms.find((c) => c.id === cid);
                  if (matched?.subject_code) setSubject(matched.subject_code);
                }}
                required
                className="w-full h-9 rounded-xl border border-stone-200 bg-stone-50 px-3 text-xs font-semibold"
              >
                <option value="" disabled>Select classroom...</option>
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} ({c.join_code})
                  </option>
                ))}
              </select>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="p-4 border-2 border-dashed border-stone-200 hover:border-emerald-400 rounded-2xl text-center cursor-pointer bg-stone-50/60"
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.png,.jpg,.jpeg,.webp,.gif"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setSelectedFile(f);
                    if (!title.trim()) setTitle(f.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " "));
                  }
                }}
              />
              {selectedFile ? (
                <p className="text-xs font-bold text-emerald-700">
                  Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                </p>
              ) : (
                <div className="space-y-1">
                  <Upload className="w-6 h-6 text-stone-400 mx-auto" />
                  <p className="text-xs font-bold text-slate-800">Choose File</p>
                  <p className="text-[11px] text-stone-400">PDF, DOC/DOCX, PPT/PPTX, TXT, PNG/JPG/WEBP</p>
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Title *</label>
              <Input
                required
                placeholder="e.g. Unit 2 - Transport Layer Protocols"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 rounded-xl text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Subject</label>
                <Input
                  placeholder="e.g. Computer Networks"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="h-9 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Topic</label>
                <Input
                  placeholder="e.g. TCP Handshake"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="h-9 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-9 rounded-xl border border-stone-200 px-3 text-xs"
                >
                  {CATEGORIES.filter((c) => c !== "All").map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between h-9 px-3 rounded-xl border border-stone-200 bg-stone-50">
                <span className="text-xs font-semibold text-slate-700">Publish</span>
                <Switch checked={isPublished} onCheckedChange={setIsPublished} />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Description</label>
              <Textarea
                rows={2}
                placeholder="Notes summary or reading instructions..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="rounded-xl text-xs"
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)} className="rounded-xl text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={uploading} className="bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl text-xs font-bold">
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Upload className="w-3.5 h-3.5 mr-1.5" />}
                Upload &amp; Publish
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editNote} onOpenChange={(open) => !open && setEditNote(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold">Edit Study Material</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              Update title, subject, topic, description, or visibility.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3 pt-2">
            <div>
              <label className="text-xs font-bold block mb-1">Title *</label>
              <Input required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="h-9 rounded-xl text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold block mb-1">Subject</label>
                <Input value={editSubject} onChange={(e) => setEditSubject(e.target.value)} className="h-9 rounded-xl text-xs" />
              </div>
              <div>
                <label className="text-xs font-bold block mb-1">Topic</label>
                <Input value={editTopic} onChange={(e) => setEditTopic(e.target.value)} className="h-9 rounded-xl text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="text-xs font-bold block mb-1">Category</label>
                <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full h-9 rounded-xl border border-stone-200 px-3 text-xs">
                  {CATEGORIES.filter((c) => c !== "All").map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between h-9 px-3 rounded-xl border border-stone-200 bg-stone-50">
                <span className="text-xs font-semibold">Published</span>
                <Switch checked={editPublished} onCheckedChange={setEditPublished} />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold block mb-1">Description</label>
              <Textarea rows={2} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="rounded-xl text-xs" />
            </div>
            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditNote(null)} className="rounded-xl text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit} className="bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl text-xs font-bold">
                {savingEdit ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!noteToDelete} onOpenChange={(open) => !open && setNoteToDelete(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-rose-700">Delete Study Material?</DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              Permanently remove "{noteToDelete?.title}" ({noteToDelete?.original_filename}) from this classroom? Enrolled students will no longer see it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" onClick={() => setNoteToDelete(null)} disabled={deleting} className="rounded-xl text-xs">
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting} className="rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700">
              {deleting ? "Deleting..." : "Delete Material"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentPreviewModal note={previewNote} isOpen={!!previewNote} onClose={() => setPreviewNote(null)} />
    </div>
  );
};
export default TeacherNotes;
