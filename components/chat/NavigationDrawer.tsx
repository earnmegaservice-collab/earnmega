import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../utils/supabase';
import { useAuth } from '../../context/AuthContext';
import { X, Edit2, Upload, Camera } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { fetchUserConnectionsAndRequests, getRealSubscriptionTier } from '../../utils/connectionsStore';

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectUser: (user: any) => void;
  onProfileUpdated?: () => void;
}

export default function NavigationDrawer({ isOpen, onClose, onSelectUser, onProfileUpdated }: NavigationDrawerProps) {
  const [users, setUsers] = useState<any[]>([]);
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'EXPLORE' | 'EDIT_PROFILE'>('EXPLORE');

  // Edit Profile State
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const [hasUnviewedStatus, setHasUnviewedStatus] = useState(false);
  const [hasStatus, setHasStatus] = useState(false);

  useEffect(() => {
    if (!user) return;

    const checkStatuses = async () => {
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: statuses } = await supabase
        .from('statuses')
        .select('id')
        .eq('user_id', user.id)
        .gt('created_at', twentyFourHoursAgo);

      if (statuses && statuses.length > 0) {
        setHasStatus(true);
        const { data: views } = await supabase
          .from('status_views')
          .select('status_id')
          .eq('viewer_id', user.id);

        const viewedIds = new Set(views?.map(v => v.status_id) || []);
        const allViewed = statuses.every(s => viewedIds.has(s.id));
        setHasUnviewedStatus(!allViewed);
      } else {
        setHasStatus(false);
      }
    };

    checkStatuses();
  }, [user]);

  const statusRingClass = hasStatus
    ? (hasUnviewedStatus ? 'ring-4 ring-purple-500 ring-offset-4 ring-offset-black/50' : 'ring-4 ring-gray-500 ring-offset-4 ring-offset-black/50')
    : '';

  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user?.id) {
      setUsers([]);
      setIsLoading(false);
      return;
    }
    if (isOpen) {
      if (activeTab === 'EXPLORE') {
        loadUsers();
      } else if (activeTab === 'EDIT_PROFILE') {
        loadCurrentUserProfile();
      }
    }
  }, [isOpen, activeTab, user?.id]);

  const loadCurrentUserProfile = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      if (error) throw error;
      if (data) {
        setEditUsername(data.username || '');
        setEditBio(data.bio || '');
        setAvatarUrl(data.avatar_url || null);
      }
    } catch (err) {
      console.error('Failed to load user profile', err);
    }
  };

  const loadUsers = async () => {
    if (!user?.id) {
      setUsers([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      // Strictly load mutually accepted connections only — never leak stranger accounts into Pillar 1 chats
      const { acceptedUserIds } = await fetchUserConnectionsAndRequests(user.id);
      const acceptedIds = Array.from(acceptedUserIds).filter((id) => id && id !== user.id);

      if (acceptedIds.length === 0) {
        setUsers([]);
        return;
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .in('id', acceptedIds);

      if (error) throw error;

      if (data) {
        const filteredUsers = data.filter((u) => u && u.id !== user.id);

        const formattedUsers = filteredUsers
          .map((u) => {
            try {
              const displayName = u.username || u.full_name || 'User';
              return {
                id: u.id,
                name: displayName,
                avatarInitials:
                  (displayName[0] || 'U').toUpperCase() + (displayName[1] || 'S').toUpperCase(),
                avatarUrl: u.avatar_url,
                bio: u.bio || 'HorPal user',
                joinDate: u.created_at ? new Date(u.created_at).toLocaleDateString() : 'Unknown',
                tier: getRealSubscriptionTier(u),
                isOnline: true,
                coinsGifted: u.coins_gifted || 0,
                isSelf: false,
                last_seen: u.updated_at || u.created_at,
                unreadCount: 0,
              };
            } catch (e) {
              return null;
            }
          })
          .filter(Boolean);

        setUsers(formattedUsers);
      }
    } catch (err) {
      console.error('Failed to load users', err);
      setUsers([]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    try {
      setIsUploading(true);
      if (!event.target.files || event.target.files.length === 0) {
        throw new Error('You must select an image to upload.');
      }

      const file = event.target.files[0];

      const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
      if (file.size > MAX_FILE_SIZE) {
        throw new Error('File size exceeds 10MB limit.');
      }
      if (!file.type.startsWith('image/')) {
        throw new Error('Invalid file type. Only images are allowed.');
      }

      const fileExt = file.name.split('.').pop();
      const fileName = `${user?.id}-${Math.random()}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('profile_images')
        .upload(filePath, file, { upsert: true });

      if (uploadError) {
        throw uploadError;
      }

      const { data } = supabase.storage.from('profile_images').getPublicUrl(filePath);
      setAvatarUrl(data.publicUrl);

      // Auto-save the profile when avatar is successfully uploaded
      if (user) {
        // Fetch current profile to append to publicImages and profile_images arrays safely
        const { data: currentProfile } = await supabase
          .from('profiles')
          .select('publicImages, profile_images')
          .eq('id', user.id)
          .single();

        const currentPublicImages = currentProfile?.publicImages || [];
        const currentProfileImages = currentProfile?.profile_images || [];

        // Avoid duplicates
        const updatedPublicImages = [...new Set([...currentPublicImages, data.publicUrl])];
        const updatedProfileImages = [...new Set([...currentProfileImages, data.publicUrl])];

        const { error: profileError } = await supabase
          .from('profiles')
          .update({
            avatar_url: data.publicUrl,
            publicImages: updatedPublicImages,
            profile_images: updatedProfileImages,
          })
          .eq('id', user.id);

        if (profileError) throw profileError;

        if (onProfileUpdated) {
            onProfileUpdated();
        }
      }
      toast.success('Avatar uploaded successfully!');
    } catch (error: any) {
      console.error('Error uploading avatar:', error);
      toast.error(error.message || 'Failed to upload avatar.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!user) return;
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          username: editUsername,
          bio: editBio,
          avatar_url: avatarUrl,
        })
        .eq('id', user.id);

      if (error) throw error;

      if (onProfileUpdated) {
          onProfileUpdated();
      }

      toast.success('Profile saved successfully!');
      // Give feedback by switching back to explore
      setActiveTab('EXPLORE');
    } catch (error: any) {
      console.error('Error saving profile:', error);
      toast.error(error.message || 'Failed to save profile.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', damping: 20, stiffness: 300 }}
            className="relative w-80 max-w-[80vw] h-full bg-white/5 backdrop-blur-2xl border-r border-white/10 shadow-2xl flex flex-col"
          >
            <div className="p-4 border-b border-white/10 flex flex-col gap-4 bg-white/5 backdrop-blur-md">
              <div className="flex justify-between items-center">
                <h2 className="text-lg font-bold text-white">Menu</h2>
                <button onClick={onClose} className="text-gray-400 hover:text-white p-2 transition-colors">
                  <X size={20} />
                </button>
              </div>
              <div className="flex bg-white/5 backdrop-blur-md p-1 rounded-xl border border-white/10 shadow-inner">
                 <button
                   onClick={() => setActiveTab('EXPLORE')}
                   className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${activeTab === 'EXPLORE' ? 'bg-indigo-600/80 text-white shadow-[0_4px_16px_rgba(79,70,229,0.4)]' : 'text-white/60 hover:text-white'}`}
                 >
                   Explore
                 </button>
                 <button
                   onClick={() => setActiveTab('EDIT_PROFILE')}
                   className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${activeTab === 'EDIT_PROFILE' ? 'bg-indigo-600/80 text-white shadow-[0_4px_16px_rgba(79,70,229,0.4)]' : 'text-white/60 hover:text-white'}`}
                 >
                   My Profile
                 </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeTab === 'EXPLORE' ? (
                isLoading ? (
                  <div className="text-center text-gray-500 py-8">Loading users...</div>
                ) : users.length === 0 ? (
                  <div className="text-center text-gray-500 py-8">No users found.</div>
                ) : (
                  users.map(u => (
                    <div
                      key={u.id}
                      onClick={() => {
                        onSelectUser(u);
                        onClose();
                      }}
                      className="flex items-center space-x-3 p-3 bg-white/5 hover:bg-white/10 backdrop-blur-xl rounded-xl cursor-pointer transition-all border border-white/10 hover:border-white/20 shadow-[0_4px_16px_rgba(0,0,0,0.2)]"
                    >
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
                        {u.avatarUrl ? (
                          <img src={u.avatarUrl} alt={u.name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-white font-bold text-sm">{u.avatarInitials}</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center">
                          <h3 className="text-sm font-bold text-gray-100 truncate mr-2">{u.name}</h3>
                          {u.tier?.toUpperCase() === 'PREMIUM' && (
                             <motion.span
                               animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }}
                               transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                               className="px-1.5 py-0.5 rounded-sm text-[8px] font-black tracking-widest uppercase bg-gradient-to-r from-yellow-300 via-yellow-600 to-yellow-300 bg-[length:200%_auto] text-black shadow-[0_0_10px_rgba(250,204,21,0.5)] border border-yellow-400/50"
                             >
                               PREMIUM
                             </motion.span>
                          )}
                          {u.tier?.toUpperCase() === 'PRO' && (
                             <motion.span
                               animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }}
                               transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
                               className="px-1.5 py-0.5 rounded-sm text-[8px] font-black tracking-widest uppercase bg-gradient-to-r from-blue-300 via-blue-600 to-blue-300 bg-[length:200%_auto] text-white shadow-[0_0_10px_rgba(96,165,250,0.5)] border border-blue-400/50"
                             >
                               PRO
                             </motion.span>
                          )}
                          {u.unreadCount > 0 && (
                            <span className="ml-2 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                              {u.unreadCount}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 truncate">{u.bio}</p>
                      </div>
                      <button className="px-3 py-1 bg-blue-600/20 text-blue-400 text-xs font-bold rounded-lg hover:bg-blue-600/30 transition-colors">
                        Chat
                      </button>
                    </div>
                  ))
                )
              ) : (
                <div className="flex flex-col gap-6 pt-2">
                  <div className="flex flex-col items-center gap-3">
                    <div className="relative group">
                      <div className="w-24 h-24 rounded-full bg-white/5 backdrop-blur-2xl border border-white/20 flex items-center justify-center overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.5)]">
                        {avatarUrl ? (
                          <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                        ) : (
                          <Camera size={32} className="text-white/50" />
                        )}
                      </div>
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                        className="absolute bottom-0 right-0 w-8 h-8 bg-indigo-600 rounded-full flex items-center justify-center text-white shadow-lg hover:bg-indigo-500 transition-colors disabled:opacity-50"
                      >
                        {isUploading ? <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Upload size={14} />}
                      </button>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleAvatarUpload}
                        accept="image/*"
                        className="hidden"
                      />
                    </div>
                    <div className="text-xs text-gray-400">Upload a square image for best results</div>
                  </div>

                  <div className="flex flex-col gap-4">
                    <div>
                      <label className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1 block">Username</label>
                      <input
                        type="text"
                        value={editUsername}
                        onChange={e => setEditUsername(e.target.value)}
                        className="w-full px-3 py-2.5 bg-black/40 border border-white/5 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/50 transition-all"
                        placeholder="Your username"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1 block">Bio</label>
                      <textarea
                        value={editBio}
                        onChange={e => setEditBio(e.target.value)}
                        className="w-full px-3 py-2.5 bg-black/40 border border-white/5 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/50 transition-all resize-none h-24"
                        placeholder="Tell us about yourself"
                      />
                    </div>
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.97 }}
                    onClick={handleSaveProfile}
                    disabled={isSaving || isUploading}
                    className="w-full bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold py-3 px-4 rounded-xl shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50 mt-4"
                  >
                    {isSaving ? 'Saving...' : 'Save Profile'}
                  </motion.button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
