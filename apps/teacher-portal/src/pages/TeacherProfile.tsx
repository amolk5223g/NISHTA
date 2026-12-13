import React, { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  Save,
  Shield,
  User as UserIcon,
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

export const TeacherProfile: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [facultyId, setFacultyId] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [department, setDepartment] = useState("");
  const [designation, setDesignation] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string>("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const syncFromUser = (u: any) => {
    if (!u) return;
    const tp = u.teacher_profile || {};
    setFullName(u.full_name || "");
    setEmail(u.email || "");
    setFacultyId(tp.faculty_id || "");
    setPhoneNumber(tp.phone_number || u.phone_number || "");
    setDepartment(tp.department || "");
    setDesignation(tp.designation || "");
    setCollegeName(tp.college_name || "");
    setAvatarUrl(tp.avatar_url || null);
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
    const trimmedFid = facultyId.trim().toUpperCase();
    const trimmedPhone = phoneNumber.trim();

    if (trimmedName.length < 2) {
      toast.error("Full name must be at least 2 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    if (trimmedFid && !/^[A-Z0-9-]{2,30}$/.test(trimmedFid)) {
      toast.error("Teacher ID must be 2–30 alphanumeric characters.");
      return;
    }
    if (trimmedPhone && !/^[0-9+\-\s()]{7,20}$/.test(trimmedPhone)) {
      toast.error("Please enter a valid phone number.");
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await profileApi.updateTeacherProfile({
        full_name: trimmedName,
        email: trimmedEmail,
        faculty_id: trimmedFid || undefined,
        phone_number: trimmedPhone || undefined,
        department: department.trim() || undefined,
        designation: designation.trim() || undefined,
        college_name: collegeName.trim() || undefined,
      });
      syncFromUser(updated);
      await refreshUser();
      toast.success("Teacher profile saved successfully.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update teacher profile.");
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
  const initials = (fullName || user?.full_name || "PR")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Teacher Profile</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Manage your faculty credentials, department affiliation, and password settings.
          </p>
        </div>
        <Badge className="self-start sm:self-auto bg-[#F0FDF4] text-[#16A34A] border border-emerald-200 px-3 py-1 rounded-full text-xs font-bold">
          <BadgeCheck className="w-3.5 h-3.5 mr-1.5" /> Faculty / Proctor Account
        </Badge>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-stone-500">
          <Loader2 className="w-6 h-6 animate-spin mr-2 text-[#16A34A]" />
          <span className="text-sm font-semibold">Loading faculty profile...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-1 rounded-3xl border-stone-200/80 shadow-xs bg-white h-fit">
            <CardContent className="p-6 flex flex-col items-center text-center space-y-4">
              <div className="relative">
                {resolvedAvatar ? (
                  <img
                    src={resolvedAvatar}
                    alt={fullName || "Teacher"}
                    className="w-28 h-28 rounded-full object-cover border-4 border-[#F0FDF4] shadow-sm"
                  />
                ) : (
                  <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#22C55E] to-[#16A34A] text-white font-black text-3xl flex items-center justify-center border-4 border-[#F0FDF4] shadow-sm">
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
                <h2 className="text-lg font-extrabold text-slate-900">{fullName || "Faculty"}</h2>
                <p className="text-xs font-mono font-bold text-[#16A34A] mt-0.5">
                  {facultyId ? `ID: ${facultyId}` : "Teacher ID Not Set"}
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
                  <Briefcase className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>{designation || "Designation not set"}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-4 h-4 text-stone-400 shrink-0" />
                  <span className="truncate">
                    {[department, collegeName].filter(Boolean).join(" • ") || "Department / College not set"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>
                    Member since{" "}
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

              <div className="w-full rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3 text-left text-[11px] text-emerald-950 flex gap-2">
                <Shield className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>
                  Role assignments, cross-instructor isolation, and audit logs are strictly enforced server-side.
                </span>
              </div>
            </CardContent>
          </Card>

          <div className="lg:col-span-2 space-y-6">
            <Card className="rounded-3xl border-stone-200/80 shadow-xs bg-white">
              <CardHeader>
                <CardTitle className="text-base font-extrabold flex items-center gap-2 text-slate-900">
                  <UserIcon className="w-4 h-4 text-[#16A34A]" />
                  Faculty Information
                </CardTitle>
                <CardDescription className="text-xs">
                  Details shown here identify your classes, assessment headers, and student proctoring rooms.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="fac-fullname" className="text-xs font-bold text-slate-700">
                        Full Name *
                      </Label>
                      <Input
                        id="fac-fullname"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        placeholder="e.g. Prof. Namrata Desai"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="fac-id" className="text-xs font-bold text-slate-700">
                        Teacher ID
                      </Label>
                      <Input
                        id="fac-id"
                        value={facultyId}
                        onChange={(e) => setFacultyId(e.target.value.toUpperCase())}
                        placeholder="e.g. FAC-CSE-104"
                        className="rounded-xl font-mono uppercase"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="fac-email" className="text-xs font-bold text-slate-700">
                        Email Address *
                      </Label>
                      <Input
                        id="fac-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        placeholder="faculty@college.edu"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="fac-phone" className="text-xs font-bold text-slate-700">
                        Phone Number
                      </Label>
                      <Input
                        id="fac-phone"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="fac-dept" className="text-xs font-bold text-slate-700">
                        Department
                      </Label>
                      <Input
                        id="fac-dept"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g. Computer Science & Engineering"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="fac-desig" className="text-xs font-bold text-slate-700">
                        Designation
                      </Label>
                      <Input
                        id="fac-desig"
                        value={designation}
                        onChange={(e) => setDesignation(e.target.value)}
                        placeholder="e.g. Assistant Professor"
                        className="rounded-xl"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1.5">
                      <Label htmlFor="fac-college" className="text-xs font-bold text-slate-700">
                        College Name
                      </Label>
                      <Input
                        id="fac-college"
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
                      className="rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold px-5"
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
                  <KeyRound className="w-4 h-4 text-[#16A34A]" />
                  Security & Password
                </CardTitle>
                <CardDescription className="text-xs">
                  Keep your faculty account secure by rotating passwords regularly (minimum 8 characters).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleChangePassword} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="fac-cur-pass" className="text-xs font-bold text-slate-700">
                        Current Password
                      </Label>
                      <Input
                        id="fac-cur-pass"
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        required
                        className="rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fac-new-pass" className="text-xs font-bold text-slate-700">
                        New Password
                      </Label>
                      <Input
                        id="fac-new-pass"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={8}
                        className="rounded-xl"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fac-conf-pass" className="text-xs font-bold text-slate-700">
                        Confirm Password
                      </Label>
                      <Input
                        id="fac-conf-pass"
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
                          <CheckCircle2 className="w-4 h-4 mr-2 text-[#16A34A]" />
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
