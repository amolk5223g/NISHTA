import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  Save,
  ShieldCheck,
  User as UserIcon,
  Building2,
  Calendar,
  Hash,
} from "lucide-react";
import { toast } from "sonner";
import { profileApi, resolveApiAssetUrl } from "@satark/shared-api";
import { useAuth } from "@/context/AuthContext";
import { getSupabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

export const StudentProfile: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [usn, setUsn] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [department, setDepartment] = useState("");
  const [semester, setSemester] = useState<string>("");
  const [division, setDivision] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string>("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const syncFromUser = (u: any) => {
    if (!u) return;
    const sp = u.student_profile || {};
    setFullName(u.full_name || "");
    setEmail(u.email || "");
    setUsn(sp.usn || sp.student_id_number || "");
    setPhoneNumber(sp.phone_number || u.phone_number || "");
    setDepartment(sp.department || "");
    setSemester(sp.semester ? String(sp.semester) : "");
    setDivision(sp.division || "");
    setCollegeName(sp.college_name || "");
    setAvatarUrl(sp.avatar_url || null);
    setCreatedAt(u.created_at || "");
  };

  useEffect(() => {
    if (user) syncFromUser(user);
    let active = true;
    profileApi
      .getMe()
      .then((fresh) => {
        if (!active) return;
        syncFromUser(fresh);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const trimmedUsn = usn.trim().toUpperCase();
    const trimmedPhone = phoneNumber.trim();

    if (trimmedName.length < 2) {
      toast.error("Full name must be at least 2 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    if (trimmedUsn && !/^[A-Z0-9-]{3,30}$/.test(trimmedUsn)) {
      toast.error("USN must be 3–30 alphanumeric characters.");
      return;
    }
    if (trimmedPhone && !/^[0-9+\-\s()]{7,20}$/.test(trimmedPhone)) {
      toast.error("Please enter a valid phone number.");
      return;
    }
    const parsedSem = semester ? Number(semester) : undefined;
    if (parsedSem !== undefined && (Number.isNaN(parsedSem) || parsedSem < 1 || parsedSem > 12)) {
      toast.error("Semester / Year must be between 1 and 12.");
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await profileApi.updateStudentProfile({
        full_name: trimmedName,
        email: trimmedEmail,
        usn: trimmedUsn || undefined,
        phone_number: trimmedPhone || undefined,
        department: department.trim() || undefined,
        semester: parsedSem,
        division: division.trim() || undefined,
        college_name: collegeName.trim() || undefined,
      });
      syncFromUser(updated);
      await refreshUser();
      toast.success("Student profile saved successfully.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update student profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Please choose a JPEG, PNG, or WEBP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be 5 MB or smaller.");
      return;
    }

    setUploadingAvatar(true);
    try {
      const res = await profileApi.uploadAvatar(file);
      setAvatarUrl(res.avatar_url);
      await refreshUser();
      toast.success("Profile picture updated.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload profile picture.");
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 8) {
      toast.error("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New password and confirmation do not match.");
      return;
    }

    setChangingPassword(true);
    try {
      await profileApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      const supabase = getSupabase();
      if (supabase) {
        await supabase.auth.updateUser({ password: newPassword }).catch(() => {});
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password updated successfully.");
    } catch (err: any) {
      const supabase = getSupabase();
      if (supabase && err?.message?.includes("Supabase password update")) {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (!error) {
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
          toast.success("Supabase password updated successfully.");
          return;
        }
      }
      toast.error(err?.message || "Failed to update password.");
    } finally {
      setChangingPassword(false);
    }
  };

  const resolvedAvatar = resolveApiAssetUrl(avatarUrl);
  const initials = (fullName || user?.full_name || "ST")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Student Profile</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Manage your academic details, contact information, and account security.
          </p>
        </div>
        <Badge className="self-start sm:self-auto bg-[#FFF2E5] text-[#D97706] border border-amber-200 px-3 py-1 rounded-full text-xs font-bold">
          <GraduationCap className="w-3.5 h-3.5 mr-1.5" /> Verified Student Account
        </Badge>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-stone-500">
          <Loader2 className="w-6 h-6 animate-spin mr-2 text-[#D97706]" />
          <span className="text-sm font-semibold">Loading student profile...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Identity Summary Card */}
          <Card className="lg:col-span-1 rounded-3xl border-stone-200/80 shadow-xs bg-white h-fit">
            <CardContent className="p-6 flex flex-col items-center text-center space-y-4">
              <div className="relative">
                {resolvedAvatar ? (
                  <img
                    src={resolvedAvatar}
                    alt={fullName || "Student"}
                    className="w-28 h-28 rounded-full object-cover border-4 border-[#FFF2E5] shadow-sm"
                  />
                ) : (
                  <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white font-black text-3xl flex items-center justify-center border-4 border-[#FFF2E5] shadow-sm">
                    {initials}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center shadow-md border-2 border-white transition-colors"
                  title="Upload profile picture"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </div>

              <div>
                <h2 className="text-lg font-extrabold text-slate-900">{fullName || "Student"}</h2>
                <p className="text-xs font-mono font-bold text-[#D97706] mt-0.5">
                  {usn ? `USN: ${usn}` : "USN Not Set"}
                </p>
              </div>

              <div className="w-full pt-4 border-t border-stone-100 space-y-2.5 text-left text-xs text-slate-600">
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-stone-400 shrink-0" />
                  <span className="truncate">{email}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>{phoneNumber || "Phone number not set"}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-4 h-4 text-stone-400 shrink-0" />
                  <span className="truncate">{collegeName || "College name not set"}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Hash className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>
                    {[department, semester ? `Sem ${semester}` : null, division ? `Div ${division}` : null]
                      .filter(Boolean)
                      .join(" • ") || "Academic cohort not set"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>
                    Joined{" "}
                    {createdAt
                      ? new Date(createdAt).toLocaleDateString(undefined, {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })
                      : "Recently"}
                  </span>
                </div>
              </div>

              <div className="w-full rounded-2xl bg-amber-50/70 border border-amber-200/70 p-3 text-left text-[11px] text-amber-900 flex gap-2">
                <ShieldCheck className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                <span>
                  Examination scores, classroom enrollment status, and role verification remain protected by faculty records.
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Right Column: Edit Details + Security */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="rounded-3xl border-stone-200/80 shadow-xs bg-white">
              <CardHeader>
                <CardTitle className="text-base font-extrabold flex items-center gap-2 text-slate-900">
                  <UserIcon className="w-4 h-4 text-[#D97706]" />
                  Personal & Academic Information
                </CardTitle>
                <CardDescription className="text-xs">
                  Keep your USN and institutional details accurate for attendance, results, and exam scorecards.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="stu-fullname" className="text-xs font-bold text-slate-700">
                        Full Name *
                      </Label>
                      <Input
                        id="stu-fullname"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        placeholder="e.g. Amol Kumbar"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stu-usn" className="text-xs font-bold text-slate-700">
                        USN (University Seat Number)
                      </Label>
                      <Input
                        id="stu-usn"
                        value={usn}
                        onChange={(e) => setUsn(e.target.value.toUpperCase())}
                        placeholder="e.g. 2BU24AD055"
                        className="rounded-xl font-mono uppercase"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stu-email" className="text-xs font-bold text-slate-700">
                        Email Address *
                      </Label>
                      <Input
                        id="stu-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        placeholder="student@college.edu"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stu-phone" className="text-xs font-bold text-slate-700">
                        Phone Number
                      </Label>
                      <Input
                        id="stu-phone"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stu-dept" className="text-xs font-bold text-slate-700">
                        Department
                      </Label>
                      <Input
                        id="stu-dept"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g. Computer Science / AI & DS"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="stu-sem" className="text-xs font-bold text-slate-700">
                          Year / Semester
                        </Label>
                        <Input
                          id="stu-sem"
                          type="number"
                          min={1}
                          max={12}
                          value={semester}
                          onChange={(e) => setSemester(e.target.value)}
                          placeholder="e.g. 5"
                          className="rounded-xl"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="stu-div" className="text-xs font-bold text-slate-700">
                          Division / Section
                        </Label>
                        <Input
                          id="stu-div"
                          value={division}
                          onChange={(e) => setDivision(e.target.value.toUpperCase())}
                          placeholder="e.g. A"
                          className="rounded-xl uppercase"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2 space-y-1.5">
                      <Label htmlFor="stu-college" className="text-xs font-bold text-slate-700">
                        College Name
                      </Label>
                      <Input
                        id="stu-college"
                        value={collegeName}
                        onChange={(e) => setCollegeName(e.target.value)}
                        placeholder="e.g. S.G. Balekundri Institute of Technology"
                        className="rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="submit"
                      disabled={savingProfile}
                      className="rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold px-5"
                    >
                      {savingProfile ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4 mr-2" />
                          Save Profile Changes
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-stone-200/80 shadow-xs bg-white">
              <CardHeader>
                <CardTitle className="text-base font-extrabold flex items-center gap-2 text-slate-900">
                  <KeyRound className="w-4 h-4 text-[#D97706]" />
                  Security & Password
                </CardTitle>
                <CardDescription className="text-xs">
                  Update your account password using a strong passphrase (minimum 8 characters).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleChangePassword} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="stu-cur-pass" className="text-xs font-bold text-slate-700">
                        Current Password
                      </Label>
                      <Input
                        id="stu-cur-pass"
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        required
                        className="rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="stu-new-pass" className="text-xs font-bold text-slate-700">
                        New Password
                      </Label>
                      <Input
                        id="stu-new-pass"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={8}
                        className="rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="stu-conf-pass" className="text-xs font-bold text-slate-700">
                        Confirm Password
                      </Label>
                      <Input
                        id="stu-conf-pass"
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        minLength={8}
                        className="rounded-xl"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={changingPassword}
                      variant="outline"
                      className="rounded-xl font-bold border-stone-300"
                    >
                      {changingPassword ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Updating...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4 mr-2 text-[#D97706]" />
                          Change Password
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};
