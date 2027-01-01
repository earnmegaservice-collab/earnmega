"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Users, Check, Camera, Search, X } from 'lucide-react';
import { supabase } from '../../utils/supabase';
import { authFetch } from '../../utils/authFetch';
import { toast } from 'react-hot-toast';
import { dispatchNotificationAction } from '../../app/actions/dispatchNotificationAction';
import { UserProfileDetails } from '../profile/UserProfileModal';
import {
  AI_FRIENDS_BOT_ID,
  SUPPORT_BOT_ID,
  isLegacyBotProfile,
  insertScopedNotification,
} from '../../utils/connectionsStore';

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onGroupCreated: (room?: any, members?: any[]) => void;
  acceptedFriends?: UserProfileDetails[];
}

function makeInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// Rules of Hooks verified: all hooks declared unconditionally above early returns
export default function CreateGroupModal({
  isOpen,
  onClose,
  userId,
  onGroupCreated,
  acceptedFriends,
}: CreateGroupModalProps) {
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroupUsers, setSelectedGroupUsers] = useState<Set<string>>(new Set());
  const [isFetchingModalUsers, setIsFetchingModalUsers] = useState(false);
  const [modalUsers, setModalUsers] = useState<UserProfileDetails[]>([]);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && userId) {
      let cancelled = false;
      const fetchAllChatListFriends = async () => {
        setIsFetchingModalUsers(true);
        try {
          // Fetch ALL accepted 1-on-1 Chat List contacts from server (real users, Bucket Users,
          // personas & Relay accounts for adults; strictly teen peers for 13-17 Safe-Space Wall).
          const map = new Map<string, UserProfileDetails>();

          // Seed immediately from Chat List prop so users see contacts with zero delay
          for (const u of acceptedFriends || []) {
            if (
              !u ||
              !u.id ||
              u.id === userId ||
              u.id === AI_FRIENDS_BOT_ID ||
              u.id === SUPPORT_BOT_ID ||
              (u as any).isGroup ||
              isLegacyBotProfile(u)
            ) {
              continue;
            }
            const rawAvatar = typeof u.avatarUrl === 'string' ? u.avatarUrl.trim() : '';
            const cleanAvatar =
              rawAvatar && !/bottts|robot|dicebear|\.svg(\?|$)/i.test(rawAvatar)
                ? rawAvatar
                : undefined;
            map.set(u.id, { ...u, avatarUrl: cleanAvatar });
          }

          const res = await authFetch('/api/pillar1/friends', { cache: 'no-store' });
          if (res.ok) {
            const json = await res.json();
            const list = Array.isArray(json?.friends) ? json.friends : [];
            for (const f of list) {
              if (
                !f?.id ||
                f.id === userId ||
                f.id === AI_FRIENDS_BOT_ID ||
                f.id === SUPPORT_BOT_ID
              ) {
                continue;
              }
              const displayName = f.name || f.full_name || f.username || 'Member';
              map.set(f.id, {
                id: f.id,
                name: displayName,
                username: f.username || displayName,
                avatarInitials: f.avatarInitials || displayName.substring(0, 2).toUpperCase(),
                avatarUrl: f.avatarUrl || f.avatar_url || undefined,
                bio: f.bio || '',
                joinDate: f.joinDate || 'Member',
                tier: f.tier || 'FREE',
                isOnline: Boolean(f.isOnline ?? f.is_online),
                coinsGifted: Number(f.coins_gifted || 0),
                isSelf: false,
                isVerified: Boolean(f.isVerified ?? f.is_verified),
                is_verified: Boolean(f.is_verified ?? f.isVerified),
                is_vip: Boolean(f.is_vip),
                is_premium: Boolean(f.is_premium),
              });
            }
          }

          if (!cancelled) {
            const merged = Array.from(map.values()).sort((a, b) => {
              if (Boolean(a.isOnline) !== Boolean(b.isOnline)) return a.isOnline ? -1 : 1;
              return String(a.name || '').localeCompare(String(b.name || ''));
            });
            setModalUsers(merged);
          }
        } catch (err) {
          console.error('Failed to fetch Chat List friends for group modal', err);
          if (!cancelled) {
            const fallback = (acceptedFriends || []).filter(
              (u) =>
                u.id !== userId &&
                u.id !== AI_FRIENDS_BOT_ID &&
                u.id !== SUPPORT_BOT_ID &&
                !(u as any).isGroup &&
                !isLegacyBotProfile(u)
            );
            setModalUsers(fallback);
          }
        } finally {
          if (!cancelled) setIsFetchingModalUsers(false);
        }
      };
      fetchAllChatListFriends();
      return () => {
        cancelled = true;
      };
    } else {
      setGroupName('');
      setGroupDescription('');
      setSearchQuery('');
      setSelectedGroupUsers(new Set());
      setAvatarFile(null);
      setAvatarPreview(null);
    }
  }, [isOpen, userId, acceptedFriends]);

  const filteredModalUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return modalUsers;
    return modalUsers.filter((u) => {
      const name = String(u.name || '').toLowerCase();
      const uname = String((u as any).username || '').toLowerCase();
      return name.includes(q) || uname.includes(q);
    });
  }, [modalUsers, searchQuery]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be less than 5MB');
      return;
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleCreateGroup = async () => {
    if (!userId || !groupName.trim() || selectedGroupUsers.size === 0) return;

    const allowedIds = new Set(modalUsers.map((u) => u.id));
    const memberIds = Array.from(selectedGroupUsers).filter((id) => allowedIds.has(id));
    if (memberIds.length === 0) {
      toast.error('Connect with people in Explore or Find first to add them to a group.');
      return;
    }

    const createPromise = async () => {
      let avatarUrl = null;
      const inviteCode = makeInviteCode();

      let { data: room, error: roomError } = await supabase
        .from('rooms')
        .insert({
          name: groupName.trim(),
          description: groupDescription.trim() || 'Tap here for group info',
          bio: groupDescription.trim() || 'Tap here for group info',
          created_by: userId,
          type: 'group',
          invite_code: inviteCode,
        })
        .select()
        .single();

      // Resilient fallback if bio/invite_code columns aren't cached on client
      if (roomError && (roomError.code === '42703' || roomError.code === 'PGRST204')) {
        const fallback = await supabase
          .from('rooms')
          .insert({
            name: groupName.trim(),
            description: groupDescription.trim() || 'Tap here for group info',
            created_by: userId,
            type: 'group',
          })
          .select()
          .single();
        room = fallback.data;
        roomError = fallback.error;
      }

      if (roomError) throw roomError;

      if (avatarFile) {
        const fileExt = avatarFile.name.split('.').pop();
        const fileName = `${room.id}-${Math.random()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(fileName, avatarFile);

        if (!uploadError) {
          const { data: publicUrlData } = supabase.storage
            .from('avatars')
            .getPublicUrl(fileName);
          avatarUrl = publicUrlData.publicUrl;

          await supabase.from('rooms').update({ avatar_url: avatarUrl }).eq('id', room.id);
        }
      }

      const participants = [
        { room_id: room.id, user_id: userId, role: 'owner' },
        ...memberIds.map((id) => ({ room_id: room.id, user_id: id, role: 'member' })),
      ];

      let { error: partError } = await supabase
        .from('room_participants')
        .insert(participants);

      if (partError) {
        // Fallback if role check rejects 'owner'
        const retryParts = [
          { room_id: room.id, user_id: userId, role: 'admin' },
          ...memberIds.map((id) => ({ room_id: room.id, user_id: id, role: 'member' })),
        ];
        const retry = await supabase.from('room_participants').insert(retryParts);
        partError = retry.error;
      }

      if (partError) throw partError;

      const { data: creatorProfile } = await supabase
        .from('profiles')
        .select('username, name, full_name')
        .eq('id', userId)
        .single();

      const creatorName =
        creatorProfile?.username || creatorProfile?.full_name || creatorProfile?.name || 'User';

      const { error: msgError } = await supabase.from('messages').insert({
        room_id: room.id,
        sender_id: userId,
        content: `${creatorName} created group "${groupName.trim()}"`,
        message_type: 'system',
        system_event_type: 'group_created',
      });

      if (msgError) console.error('Failed to insert genesis system message', msgError);

      const dispatchPromises = memberIds.map(async (memberId) => {
        await insertScopedNotification({
          recipientId: memberId,
          senderId: userId,
          type: 'GROUP_INVITE',
          message: `${creatorName} added you to "${groupName.trim()}"`,
        });
        return dispatchNotificationAction({
          recipientId: memberId,
          actorId: userId,
          type: 'GROUP_INVITE',
          title: 'New Group Invite',
          body: `${creatorName} added you to "${groupName.trim()}"`,
        });
      });
      Promise.allSettled(dispatchPromises).catch(console.error);

      return {
        room: { ...room, avatar_url: avatarUrl || room.avatar_url, invite_code: room.invite_code || inviteCode },
        participants,
      };
    };

    const promise = createPromise();
    toast.promise(promise, {
      loading: 'Securing Group Channel...',
      success: 'Group Chat Created Successfully!',
      error: (err) => `Creation Failed: ${err.message}`,
    });

    try {
      const { room: createdRoom, participants } = await promise;
      onGroupCreated(createdRoom, participants);
      onClose();
    } catch (_err) {
      // Toast handles the error display
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4">
      <motion.div
        initial={{ y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0 }}
        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
        className="bg-neutral-950/95 backdrop-blur-2xl border-t border-white/10 sm:border p-5 sm:p-6 rounded-t-[32px] sm:rounded-3xl shadow-2xl w-full max-w-md max-h-[92dvh] flex flex-col relative pb-8 sm:pb-6"
      >
        <div className="w-12 h-1.5 bg-white/20 rounded-full mx-auto mb-4 sm:hidden shrink-0" />

        <div className="flex items-center justify-between mb-4 shrink-0">
          <h3 className="text-2xl font-black text-white flex items-center tracking-tight">
            <Users className="mr-2.5 text-fuchsia-500" size={26} /> Group Setup
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70 hover:text-white transition-colors"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 pr-1 space-y-4">
          <div className="flex justify-center">
            <div
              className="relative group cursor-pointer"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="w-20 h-20 rounded-full overflow-hidden bg-white/10 border-2 border-dashed border-white/20 flex items-center justify-center transition-all group-hover:border-fuchsia-500">
                {avatarPreview ? (
                  <img src={avatarPreview} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <Camera
                    className="text-white/40 group-hover:text-fuchsia-500 transition-colors"
                    size={28}
                  />
                )}
              </div>
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-full">
                <span className="text-white text-[11px] font-bold">Upload</span>
              </div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImageChange}
                accept="image/*"
                className="hidden"
              />
            </div>
          </div>

          <div>
            <label className="text-white/50 text-xs font-bold uppercase tracking-wider mb-1.5 block">
              Group Name
            </label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Enter group name"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/40 focus:outline-none focus:border-fuchsia-500/50"
            />
          </div>

          <div>
            <label className="text-white/50 text-xs font-bold uppercase tracking-wider mb-1.5 block">
              Group Bio
            </label>
            <input
              type="text"
              value={groupDescription}
              onChange={(e) => setGroupDescription(e.target.value)}
              placeholder="What's this group about?"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/40 focus:outline-none focus:border-fuchsia-500/50"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-white/60 text-xs font-bold uppercase tracking-wider">
                Select Friends ({modalUsers.length})
              </label>
              <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-500/40 text-fuchsia-300">
                Selected: {selectedGroupUsers.size}
              </span>
            </div>

            <div className="relative mb-2.5">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search friends by name or @username..."
                className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-8 py-2 text-sm text-white placeholder-white/40 focus:outline-none focus:border-fuchsia-500/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="max-h-[45dvh] overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
              {isFetchingModalUsers && modalUsers.length === 0 ? (
                <div className="text-white/50 text-sm text-center py-6">
                  Loading all your Chat List friends...
                </div>
              ) : filteredModalUsers.length === 0 ? (
                <div className="text-white/60 text-xs font-medium text-center py-6 px-4 bg-white/[0.03] border border-white/10 rounded-2xl leading-relaxed">
                  {modalUsers.length === 0
                    ? 'Connect with people in Explore or Find first to add them to a group.'
                    : 'No matching friends found.'}
                </div>
              ) : (
                filteredModalUsers.map((u) => {
                  const isSelected = selectedGroupUsers.has(u.id);
                  const username = (u as any).username;
                  return (
                    <div
                      key={u.id}
                      onClick={() => {
                        const newSet = new Set(selectedGroupUsers);
                        if (newSet.has(u.id)) newSet.delete(u.id);
                        else newSet.add(u.id);
                        setSelectedGroupUsers(newSet);
                      }}
                      className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-fuchsia-500/20 border border-fuchsia-500/40'
                          : 'bg-white/5 border border-white/5 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-fuchsia-600/30 to-purple-600/30 flex items-center justify-center border border-white/10">
                            {u.avatarUrl ? (
                              <img
                                src={u.avatarUrl}
                                alt={u.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-xs font-bold text-white/80">
                                {u.avatarInitials}
                              </span>
                            )}
                          </div>
                          {u.isOnline && (
                            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-neutral-950" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="text-white text-sm font-bold block truncate">
                            {u.name}
                          </span>
                          {username && (
                            <span className="text-[11px] text-white/45 block truncate">
                              @{username}
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-fuchsia-500 border-fuchsia-500 text-white'
                            : 'border-white/20'
                        }`}
                      >
                        {isSelected && <Check size={12} />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="pt-4 shrink-0 space-y-2 border-t border-white/10 mt-3">
          <button
            onClick={handleCreateGroup}
            disabled={!groupName.trim() || selectedGroupUsers.size === 0}
            className="w-full bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:from-fuchsia-500 hover:to-purple-500 text-white font-bold text-base py-3.5 rounded-2xl transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Create Group{selectedGroupUsers.size > 0 ? ` (${selectedGroupUsers.size})` : ''}
          </button>

          <button
            onClick={onClose}
            className="w-full bg-white/10 hover:bg-white/20 text-white font-bold text-sm py-3 rounded-2xl transition-all active:scale-[0.98]"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}
