import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import tw from 'twrnc';
import { Ionicons } from '@expo/vector-icons';
import AuthenticatedSosImage from './AuthenticatedSosImage';
import { formatFileSize, formatSosTimestamp } from '../utils/sosHelper';

export default function SosPhotoViewerModal({
  visible,
  onClose,
  attachments = [],
  initialIndex = 0,
  sosId,
}) {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    if (visible) {
      const validIndex = Math.max(0, Math.min(initialIndex || 0, (attachments?.length || 1) - 1));
      setCurrentIndex(validIndex);
    }
  }, [visible, initialIndex, attachments]);

  if (!visible || !attachments || attachments.length === 0) {
    return null;
  }

  const currentAttachment = attachments[currentIndex] || attachments[0];
  const hasMultiple = attachments.length > 1;

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const handleNext = () => {
    if (currentIndex < attachments.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={tw`flex-1 bg-black/95 justify-between`}>
        <SafeAreaView style={tw`flex-1`}>
          {/* Header */}
          <View style={tw`flex-row items-center justify-between px-4 py-3 border-b border-gray-800`}>
            <View style={tw`flex-row items-center`}>
              <View style={tw`w-2 h-2 rounded-full bg-red-500 mr-2`} />
              <Text style={tw`text-white font-bold text-sm`}>
                Foto Bukti Darurat
              </Text>
              {hasMultiple && (
                <Text style={tw`text-gray-400 text-xs ml-2`}>
                  ({currentIndex + 1} dari {attachments.length})
                </Text>
              )}
            </View>

            <TouchableOpacity
              onPress={onClose}
              style={tw`w-9 h-9 rounded-full bg-white/10 items-center justify-center`}
              accessibilityLabel="Tutup"
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* Main Photo Area */}
          <View style={tw`flex-1 items-center justify-center px-4 py-3 relative`}>
            {currentAttachment && (
              <AuthenticatedSosImage
                sosId={sosId || currentAttachment.sosId}
                attachmentId={currentAttachment.id}
                variant="full"
                style={tw`w-full h-full bg-transparent`}
                imageStyle={tw`w-full h-full`}
                resizeMode="contain"
                fallbackText="Ketuk untuk muat ulang foto"
              />
            )}

            {/* Nav Arrows */}
            {hasMultiple && currentIndex > 0 && (
              <TouchableOpacity
                onPress={handlePrev}
                style={[
                  tw`absolute left-4 w-11 h-11 rounded-full bg-black/60 border border-white/20 items-center justify-center`,
                  Platform.OS === 'web' ? { cursor: 'pointer' } : {},
                ]}
                accessibilityLabel="Foto Sebelumnya"
              >
                <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            )}

            {hasMultiple && currentIndex < attachments.length - 1 && (
              <TouchableOpacity
                onPress={handleNext}
                style={[
                  tw`absolute right-4 w-11 h-11 rounded-full bg-black/60 border border-white/20 items-center justify-center`,
                  Platform.OS === 'web' ? { cursor: 'pointer' } : {},
                ]}
                accessibilityLabel="Foto Berikutnya"
              >
                <Ionicons name="chevron-forward" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Footer Info & Thumbnails Strip */}
          <View style={tw`px-4 py-3 border-t border-gray-800`}>
            <View style={tw`flex-row items-center justify-between mb-2`}>
              <Text style={tw`text-gray-400 text-xs`}>
                Ukuran: {formatFileSize(currentAttachment?.sizeBytes)}
              </Text>
              <Text style={tw`text-gray-400 text-xs`}>
                Diunggah: {formatSosTimestamp(currentAttachment?.createdAt)}
              </Text>
            </View>

            {hasMultiple && (
              <View style={tw`flex-row justify-center gap-2 mt-1`}>
                {attachments.map((att, idx) => (
                  <TouchableOpacity
                    key={att.id || String(idx)}
                    onPress={() => setCurrentIndex(idx)}
                    style={[
                      tw`w-12 h-12 rounded-lg overflow-hidden border-2`,
                      currentIndex === idx ? tw`border-red-500` : tw`border-transparent opacity-60`,
                    ]}
                  >
                    <AuthenticatedSosImage
                      sosId={sosId || att.sosId}
                      attachmentId={att.id}
                      variant="thumb"
                      style={tw`w-full h-full`}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
