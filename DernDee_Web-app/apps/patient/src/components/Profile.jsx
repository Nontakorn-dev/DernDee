import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Check } from 'lucide-react';
import { useUserAuth } from '@shared/context/UserAuthContext.jsx';
import { useAppLanguage } from '@shared/hooks/useAppLanguage.js';
import { updateUserProfile, uploadProfileImage } from '@shared/services/profileService.js';
import ProfileAvatarCrop from './ProfileAvatarCrop.jsx';
import './Profile.css';
import stepdeeLogo from '@shared/assets/images/stepdee-logo.png';

function Profile() {
    const { user, logOut, profile, refreshProfile } = useUserAuth();
    const isTh = useAppLanguage() === 'th';
    const navigate = useNavigate();
    const [userProfile, setUserProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isEditing, setIsEditing] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [copiedPatientId, setCopiedPatientId] = useState(false);

    // Initialize formData with complete structure
    const [formData, setFormData] = useState({
        displayName: '',
        email: '',
        phone: '',
        dateOfBirth: '',
        weight: '',
        height: '',
        bloodType: '',
        allergies: '',
        medicalConditions: '',
        medications: '',
        emergencyContact: {
            name: '',
            relationship: '',
            phone: ''
        },
        preferences: {
            notifications: true,
            dataSharing: true,
            language: 'en'
        }
    });

    const fileInputRef = useRef();
    const [cropFile, setCropFile] = useState(null);

    useEffect(() => {
        if (user) {
            void fetchUserProfile();
        }
    }, [profile, user]);

    const fetchUserProfile = async () => {
        try {
            const data = profile || await refreshProfile();

            if (data) {
                const mappedProfile = {
                    ...data,
                    photoURL: data.avatar_url || null,
                };
                setUserProfile(mappedProfile);

                const newFormData = {
                    displayName: data.full_name || user.displayName || '',
                    email: data.email || user.email || '',
                    phone: data.phone || '',
                    dateOfBirth: data.date_of_birth || '',
                    weight: data.weight_kg?.toString() || '',
                    height: data.height_cm?.toString() || '',
                    bloodType: data.blood_type || '',
                    allergies: data.allergies || '',
                    medicalConditions: data.medical_conditions || '',
                    medications: data.medications || '',
                    emergencyContact: data.emergency_contact || {
                        name: '',
                        relationship: '',
                        phone: ''
                    },
                    preferences: data.preferences || {
                        notifications: true,
                        dataSharing: true,
                        language: 'en'
                    }
                };

                setFormData(newFormData);
            } else {
                const defaultFormData = {
                    displayName: user.displayName || user.email || '',
                    email: user.email || '',
                    phone: '',
                    dateOfBirth: '',
                    weight: '',
                    height: '',
                    bloodType: '',
                    allergies: '',
                    medicalConditions: '',
                    medications: '',
                    emergencyContact: {
                        name: '',
                        relationship: '',
                        phone: ''
                    },
                    preferences: {
                        notifications: true,
                        dataSharing: true,
                        language: 'en'
                    }
                };

                setFormData(defaultFormData);
            }
        } catch (error) {
            setError('Failed to load profile data');
        } finally {
            setLoading(false);
        }
    };

    const handleImageUpload = (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;

        setError('');

        if (!file.type.startsWith('image/')) {
            setError('Please select an image file');
            return;
        }

        if (file.size > 8 * 1024 * 1024) {
            setError('Image size must be less than 8MB');
            return;
        }

        setCropFile(file);
    };

    const handleCropConfirm = async (croppedFile) => {
        setUploadingImage(true);
        setError('');

        try {
            const downloadURL = await uploadProfileImage(user.uid, croppedFile);
            await refreshProfile();
            setUserProfile((prev) => ({ ...prev, photoURL: downloadURL, avatar_url: downloadURL }));
            setCropFile(null);
            setSuccess('Profile image updated successfully!');
            setTimeout(() => setSuccess(''), 3000);
        } catch (error) {
            setError(`Failed to upload image: ${error.message}`);
        } finally {
            setUploadingImage(false);
        }
    };

    const handleInputChange = (field, value) => {
        if (field.includes('.')) {
            const [parent, child] = field.split('.');
            setFormData(prev => ({
                ...prev,
                [parent]: {
                    ...prev[parent],
                    [child]: value
                }
            }));
        } else {
            setFormData(prev => ({
                ...prev,
                [field]: value
            }));
        }
    };

    const handleSaveProfile = async () => {
        setSaving(true);
        setError('');
        setSuccess('');

        try {
            if (!user || !user.uid) {
                throw new Error('User not authenticated');
            }

            // Calculate BMI if weight and height are provided
            const updatedProfile = await updateUserProfile(user.uid, {
                ...formData,
                preferences: undefined,
            });

            setUserProfile(prev => ({
                ...prev,
                ...updatedProfile,
                photoURL: updatedProfile.avatar_url || prev?.photoURL || null,
            }));
            await refreshProfile();
            setIsEditing(false);
            setSuccess('Profile updated successfully!');

            // Clear success message after 3 seconds
            setTimeout(() => setSuccess(''), 3000);

        } catch (error) {
            console.error('Save error:', error);
            setError(`Failed to save profile: ${error.message}`);
            // Reset editing state on error
            setIsEditing(true);
        } finally {
            setSaving(false);
        }
    };

    const handleLogout = async () => {
        try {
            await logOut();
            navigate('/login');
        } catch (error) {
            setError('Failed to logout');
        }
    };

    const calculateBMI = () => {
        if (formData.weight && formData.height) {
            const weightKg = parseFloat(formData.weight);
            const heightM = parseFloat(formData.height) / 100;
            if (weightKg > 0 && heightM > 0) {
                return (weightKg / (heightM * heightM)).toFixed(1);
            }
        }
        return null;
    };

    const patientUserId = user?.uid || userProfile?.id || '';

    const handleCopyPatientId = async () => {
        if (!patientUserId) {
            return;
        }

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(patientUserId);
            } else {
                const temporaryInput = document.createElement('textarea');
                temporaryInput.value = patientUserId;
                temporaryInput.setAttribute('readonly', '');
                temporaryInput.style.position = 'absolute';
                temporaryInput.style.left = '-9999px';
                document.body.appendChild(temporaryInput);
                temporaryInput.select();
                document.execCommand('copy');
                document.body.removeChild(temporaryInput);
            }

            setCopiedPatientId(true);
            window.setTimeout(() => setCopiedPatientId(false), 2000);
        } catch (copyError) {
            console.error('Failed to copy patient ID:', copyError);
        }
    };

    if (loading) {
        return (
            <div className="stepd-page flex items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-11 h-11 border-[3px] border-sky-200 border-t-blue-600 rounded-full animate-spin"></div>
                    <p className="text-[15px] font-medium text-slate-600">{isTh ? 'กำลังโหลดข้อมูลส่วนตัว...' : 'Loading profile...'}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="stepd-page flex flex-col">
            <header className="stepd-topbar px-4 sm:px-6">
                <div className="mx-auto max-w-5xl md:portrait:max-w-[740px] flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={() => navigate('/home')}
                        className="w-10 h-10 -ml-1 rounded-full text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
                        aria-label={isTh ? 'กลับหน้าหลัก' : 'Back to Home'}
                    >
                        <ArrowLeft className="w-[22px] h-[22px]" />
                    </button>
                    <img src={stepdeeLogo} alt="StepD" className="h-8 sm:h-9 md:portrait:h-10 object-contain" />
                    <div className="w-10" />
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 w-full p-4 sm:p-6 md:portrait:px-7 md:portrait:pt-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] max-w-5xl md:portrait:max-w-[740px] mx-auto">
                {/* Error and Success Messages */}
                {error && (
                    <div className="bg-red-50 border-2 border-red-200 text-red-700 px-4 py-3 rounded-xl mb-4 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="text-lg">⚠️</span>
                            <span>{error}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            {error.includes('Failed to save profile') && (
                                <button
                                    onClick={handleSaveProfile}
                                    className="bg-blue-500 text-white px-3 py-1 rounded-lg text-sm font-semibold hover:bg-blue-600 transition-colors"
                                >
                                    Retry
                                </button>
                            )}
                            <button
                                onClick={() => setError('')}
                                className="text-red-700 hover:bg-red-100 rounded-full w-6 h-6 flex items-center justify-center font-bold"
                            >
                                ×
                            </button>
                        </div>
                    </div>
                )}

                {success && (
                    <div className="bg-green-50 border-2 border-green-200 text-green-700 px-4 py-3 rounded-xl mb-4 text-center">
                        {success}
                    </div>
                )}

                {/* Profile Photo Section */}
                <div className="bg-gradient-to-br from-white via-blue-50 to-blue-100 border-2 border-blue-200 rounded-2xl sm:rounded-3xl shadow-2xl p-5 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5 relative">
                    {/* <button
                        onClick={() => navigate('/home')}
                        className="absolute top-4 sm:top-5 md:top-6 left-4 sm:left-5 md:left-6 p-2 hover:bg-white/80 rounded-full transition-colors flex-shrink-0 z-10"
                    >
                        <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 text-gray-700" />
                    </button> */}
                    <div className="flex flex-col items-center text-center">
                        <div className="relative mb-4">
                            <div className="w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32 lg:w-36 lg:h-36 xl:w-40 xl:h-40 rounded-full border-4 border-white overflow-hidden bg-white shadow-2xl relative group">
                                {userProfile?.photoURL ? (
                                    <img
                                        src={userProfile.photoURL}
                                        alt="Profile"
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-blue-600 font-bold text-2xl sm:text-3xl md:text-4xl lg:text-5xl">
                                        {user?.displayName?.charAt(0) || user?.email?.charAt(0) || 'U'}
                                    </div>
                                )}
                                {isEditing && (
                                    <button
                                        className="absolute inset-0 flex items-center justify-center bg-black/40 rounded-full cursor-pointer"
                                        onClick={() => fileInputRef.current.click()}
                                        disabled={uploadingImage}
                                    >
                                        {uploadingImage ? (
                                            <div className="w-8 h-8 border-4 border-white border-t-transparent rounded-full animate-spin"></div>
                                        ) : (
                                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" className="w-8 h-8">
                                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                                                <circle cx="12" cy="13" r="4"></circle>
                                            </svg>
                                        )}
                                    </button>
                                )}
                            </div>
                        </div>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleImageUpload}
                            style={{ display: 'none' }}
                        />
                        <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-bold text-gray-800 mb-2">{formData.displayName || 'User Name'}</h2>
                        <p className="text-base sm:text-lg md:text-xl text-gray-700">{formData.email}</p>
                        <div className="mt-4 w-full max-w-2xl rounded-2xl bg-white/80 px-4 py-4 text-left shadow-lg ring-1 ring-blue-100 backdrop-blur">
                            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600 sm:text-xs">Patient User ID</p>
                            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <p className="break-all font-mono text-sm text-gray-800 sm:text-base">{patientUserId || '-'}</p>
                                <button
                                    type="button"
                                    onClick={handleCopyPatientId}
                                    className="inline-flex w-fit items-center gap-2 rounded-full border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-50"
                                >
                                    {copiedPatientId ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                    <span>{copiedPatientId ? 'Copied' : 'Copy ID'}</span>
                                </button>
                            </div>
                        </div>

                        {/* Edit/Save Buttons */}
                        <div className="mt-4 flex gap-3">
                            {!isEditing ? (
                                <button
                                    onClick={() => setIsEditing(true)}
                                    className="bg-white text-blue-600 px-6 py-2.5 rounded-full font-semibold hover:bg-blue-50 transition-colors shadow-lg hover:shadow-xl transform hover:scale-105"
                                >
                                    Edit Profile
                                </button>
                            ) : (
                                <>
                                    <button
                                        onClick={() => {
                                            setIsEditing(false);
                                            fetchUserProfile();
                                        }}
                                        className="bg-gray-500 text-white px-6 py-2.5 rounded-full font-semibold hover:bg-gray-600 transition-colors shadow-lg"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={handleSaveProfile}
                                        disabled={saving}
                                        className="bg-blue-600 text-white px-6 py-2.5 rounded-full font-semibold hover:bg-blue-700 transition-colors shadow-lg hover:shadow-xl transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {saving ? 'Saving...' : 'Save Changes'}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>

                {/* Personal Information */}
                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5">
                    <h3 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-bold text-gray-800 mb-4 sm:mb-5 flex items-center gap-2">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                            <circle cx="12" cy="7" r="4"></circle>
                        </svg>
                        Personal Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Full Name</label>
                            <input
                                type="text"
                                value={formData.displayName}
                                onChange={(e) => handleInputChange('displayName', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Enter your full name"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.displayName ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Phone Number</label>
                            <input
                                type="tel"
                                value={formData.phone}
                                onChange={(e) => handleInputChange('phone', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Enter your phone number"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.phone ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Date of Birth</label>
                            <input
                                type="date"
                                value={formData.dateOfBirth}
                                onChange={(e) => handleInputChange('dateOfBirth', e.target.value)}
                                disabled={!isEditing}
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.dateOfBirth ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                    </div>
                </div>

                {/* Medical Information */}
                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5">
                    <h3 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-bold text-gray-800 mb-4 sm:mb-5 flex items-center gap-2">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path>
                        </svg>
                        Medical Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Weight (kg)</label>
                            <input
                                type="number"
                                value={formData.weight}
                                onChange={(e) => handleInputChange('weight', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Enter weight"
                                min="0"
                                step="0.1"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.weight ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Height (cm)</label>
                            <input
                                type="number"
                                value={formData.height}
                                onChange={(e) => handleInputChange('height', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Enter height"
                                min="0"
                                step="0.1"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.height ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Blood Type</label>
                            <select
                                value={formData.bloodType}
                                onChange={(e) => handleInputChange('bloodType', e.target.value)}
                                disabled={!isEditing}
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.bloodType ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            >
                                <option value="">Select blood type</option>
                                <option value="A+">A+</option>
                                <option value="A-">A-</option>
                                <option value="B+">B+</option>
                                <option value="B-">B-</option>
                                <option value="AB+">AB+</option>
                                <option value="AB-">AB-</option>
                                <option value="O+">O+</option>
                                <option value="O-">O-</option>
                            </select>
                        </div>
                        {calculateBMI() && (
                            <div className="flex flex-col">
                                <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">BMI</label>
                                <div className="px-4 py-3 rounded-xl bg-white border-2 border-gray-200">
                                    <span className="text-2xl sm:text-3xl font-bold text-gray-900 mr-2">{calculateBMI()}</span>
                                    <span className="text-sm sm:text-base text-gray-600">
                                        {calculateBMI() < 18.5 ? 'Underweight' :
                                            calculateBMI() < 25 ? 'Normal' :
                                                calculateBMI() < 30 ? 'Overweight' : 'Obese'}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="flex flex-col mt-4">
                        <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Allergies</label>
                        <textarea
                            value={formData.allergies}
                            onChange={(e) => handleInputChange('allergies', e.target.value)}
                            disabled={!isEditing}
                            placeholder="List any allergies (e.g., peanuts, penicillin)"
                            rows="3"
                            className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base resize-none ${formData.allergies ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                }`}
                        />
                    </div>
                    <div className="flex flex-col mt-4">
                        <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Medical Conditions</label>
                        <textarea
                            value={formData.medicalConditions}
                            onChange={(e) => handleInputChange('medicalConditions', e.target.value)}
                            disabled={!isEditing}
                            placeholder="List any medical conditions"
                            rows="3"
                            className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base resize-none ${formData.medicalConditions ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                }`}
                        />
                    </div>
                    <div className="flex flex-col mt-4">
                        <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Current Medications</label>
                        <textarea
                            value={formData.medications}
                            onChange={(e) => handleInputChange('medications', e.target.value)}
                            disabled={!isEditing}
                            placeholder="List current medications and dosages"
                            rows="3"
                            className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base resize-none ${formData.medications ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                }`}
                        />
                    </div>
                </div>

                {/* Emergency Contact */}
                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5">
                    <h3 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-bold text-gray-800 mb-4 sm:mb-5 flex items-center gap-2">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                        </svg>
                        Emergency Contact
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Contact Name</label>
                            <input
                                type="text"
                                value={formData.emergencyContact?.name || ''}
                                onChange={(e) => handleInputChange('emergencyContact.name', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Emergency contact name"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.emergencyContact?.name ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Relationship</label>
                            <input
                                type="text"
                                value={formData.emergencyContact?.relationship || ''}
                                onChange={(e) => handleInputChange('emergencyContact.relationship', e.target.value)}
                                disabled={!isEditing}
                                placeholder="e.g., Spouse, Parent"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.emergencyContact?.relationship ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                        <div className="flex flex-col">
                            <label className="text-sm sm:text-base font-semibold text-gray-700 mb-2">Phone Number</label>
                            <input
                                type="tel"
                                value={formData.emergencyContact?.phone || ''}
                                onChange={(e) => handleInputChange('emergencyContact.phone', e.target.value)}
                                disabled={!isEditing}
                                placeholder="Emergency contact phone"
                                className={`px-4 py-2.5 rounded-xl border-2 focus:border-blue-600 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed text-sm sm:text-base ${formData.emergencyContact?.phone ? 'border-blue-400 text-gray-900 font-medium' : 'border-blue-300 text-gray-600'
                                    }`}
                            />
                        </div>
                    </div>
                </div>

                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5">
                    <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800 mb-3">Preferences</h3>
                    <p className="text-sm text-gray-600 mb-4">Theme, language, step goal, notifications, and data sharing are managed in Settings.</p>
                    <button
                        type="button"
                        onClick={() => navigate('/settings')}
                        className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md transition-colors hover:bg-blue-700"
                    >
                        Open Settings
                    </button>
                </div>

                {/* Account Actions */}
                <div className="bg-white border-2 border-blue-100 rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-5 md:p-6 lg:p-7 xl:p-8 mb-3 sm:mb-4 md:mb-5">
                    <h3 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-bold text-gray-800 mb-4 sm:mb-5 flex items-center gap-2">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                            <polyline points="16,17 21,12 16,7"></polyline>
                            <line x1="21" y1="12" x2="9" y2="12"></line>
                        </svg>
                        Account
                    </h3>
                    <div className="flex justify-center">
                        <button
                            onClick={handleLogout}
                            className="bg-red-500 hover:bg-red-600 text-white px-8 py-3 rounded-full font-semibold transition-colors shadow-lg hover:shadow-xl transform hover:scale-105 flex items-center gap-2"
                        >
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                                <polyline points="16,17 21,12 16,7"></polyline>
                                <line x1="21" y1="12" x2="9" y2="12"></line>
                            </svg>
                            Sign Out
                        </button>
                    </div>
                </div>
            </main>

            {cropFile && (
                <ProfileAvatarCrop
                    file={cropFile}
                    onCancel={() => setCropFile(null)}
                    onConfirm={handleCropConfirm}
                />
            )}
        </div>
    );
}

export default Profile; 