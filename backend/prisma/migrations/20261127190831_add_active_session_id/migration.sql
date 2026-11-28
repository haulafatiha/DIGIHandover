-- CreateTable
CREATE TABLE `checklistitem` (
    `id` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `severity` VARCHAR(191) NOT NULL DEFAULT 'Minor',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `handover` (
    `id` VARCHAR(191) NOT NULL,
    `handoverNo` VARCHAR(50) NULL,
    `noPolisi` VARCHAR(50) NOT NULL,
    `shift` VARCHAR(191) NOT NULL,
    `status` VARCHAR(50) NOT NULL,
    `type` VARCHAR(191) NOT NULL DEFAULT 'mulai',
    `locationLat` DOUBLE NULL,
    `locationLng` DOUBLE NULL,
    `locationAddress` TEXT NULL,
    `locationVillage` VARCHAR(100) NULL,
    `locationDistrict` VARCHAR(100) NULL,
    `locationCity` VARCHAR(100) NULL,
    `locationProvince` VARCHAR(100) NULL,
    `locationCountry` VARCHAR(100) NULL,
    `amt1` VARCHAR(100) NULL,
    `amt2` VARCHAR(100) NULL,
    `timestamp` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `notes` TEXT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Handover_userId_fkey`(`userId`),
    INDEX `handover_createdAt_status_noPolisi_idx`(`createdAt`, `status`, `noPolisi`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `handoveritem` (
    `id` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `isGood` BOOLEAN NOT NULL,
    `handoverId` VARCHAR(191) NOT NULL,
    `severity` VARCHAR(191) NULL,
    `notes` VARCHAR(191) NULL,
    `repairNote` VARCHAR(191) NULL,
    `repairPhotoUrl` VARCHAR(191) NULL,
    `isRepaired` BOOLEAN NOT NULL DEFAULT false,
    `adminRejectionNote` VARCHAR(191) NULL,

    INDEX `HandoverItem_handoverId_fkey`(`handoverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `issue` (
    `id` VARCHAR(191) NOT NULL,
    `handoverId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'ONGOING',
    `resolvedAt` DATETIME(3) NULL,
    `repairRequestedAt` DATETIME(3) NULL,
    `resolvedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Issue_handoverId_key`(`handoverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `amt_issue` (
    `id` VARCHAR(191) NOT NULL,
    `handoverId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `amtName` VARCHAR(191) NOT NULL,
    `amtRole` VARCHAR(191) NULL DEFAULT 'AMT_1',
    `itemName` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL DEFAULT 'B',
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `notes` TEXT NULL,
    `actionTaken` TEXT NULL,
    `resolvedAt` DATETIME(3) NULL,
    `resolvedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `amt_issue_handoverId_idx`(`handoverId`),
    INDEX `amt_issue_userId_idx`(`userId`),
    INDEX `amt_issue_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `photo` (
    `id` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `url` VARCHAR(191) NOT NULL,
    `thumbnailUrl` VARCHAR(191) NULL,
    `previewUrl` VARCHAR(191) NULL,
    `originalSize` INTEGER NULL,
    `handoverId` VARCHAR(191) NOT NULL,

    INDEX `Photo_handoverId_fkey`(`handoverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user` (
    `id` VARCHAR(191) NOT NULL,
    `username` VARCHAR(191) NOT NULL,
    `password` VARCHAR(191) NOT NULL,
    `role` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `jabatan` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `refreshToken` TEXT NULL,
    `fcmToken` VARCHAR(191) NULL,
    `deletedAt` DATETIME(3) NULL,
    `activeSessionId` VARCHAR(100) NULL,
    `sessionStartedAt` DATETIME(3) NULL,
    `sessionLastActivityAt` DATETIME(3) NULL,
    `sessionExpiresAt` DATETIME(3) NULL,

    UNIQUE INDEX `User_username_key`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vehicle` (
    `id` VARCHAR(191) NOT NULL,
    `noPolisi` VARCHAR(191) NOT NULL,
    `barcode` VARCHAR(191) NOT NULL,
    `jenisKendaraan` VARCHAR(191) NULL,
    `kapasitas` INTEGER NULL,
    `brand` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'READY_TO_START',
    `isManualMaintenance` BOOLEAN NOT NULL DEFAULT false,
    `maintenanceReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Vehicle_noPolisi_key`(`noPolisi`),
    UNIQUE INDEX `Vehicle_barcode_key`(`barcode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `message` TEXT NOT NULL,
    `isRead` BOOLEAN NOT NULL DEFAULT false,
    `type` VARCHAR(191) NOT NULL DEFAULT 'INFO',
    `targetRole` VARCHAR(191) NULL DEFAULT 'ADMIN',
    `targetUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actionType` VARCHAR(191) NULL,
    `actionId` VARCHAR(191) NULL,
    `noPolisi` VARCHAR(191) NULL,

    INDEX `notification_targetUserId_idx`(`targetUserId`),
    INDEX `notification_targetRole_idx`(`targetRole`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_log` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `details` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actionType` VARCHAR(191) NULL,
    `actionId` VARCHAR(191) NULL,
    `noPolisi` VARCHAR(191) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_request` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `reason` TEXT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `adminNotes` VARCHAR(500) NULL,
    `resetByAdminId` VARCHAR(191) NULL,
    `newPasswordHash` VARCHAR(191) NULL,
    `resetAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `password_reset_request_status_idx`(`status`),
    INDEX `password_reset_request_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_notification_log` (
    `id` VARCHAR(191) NOT NULL,
    `adminId` VARCHAR(191) NULL,
    `handoverId` VARCHAR(191) NULL,
    `emailAddress` VARCHAR(191) NOT NULL,
    `subject` VARCHAR(191) NULL,
    `emailType` VARCHAR(191) NOT NULL DEFAULT 'SYSTEM',
    `emailStatus` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `errorMessage` TEXT NULL,
    `retryCount` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `email_notification_log_emailStatus_idx`(`emailStatus`),
    INDEX `email_notification_log_adminId_idx`(`adminId`),
    INDEX `email_notification_log_handoverId_idx`(`handoverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `system_setting` (
    `id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(191) NOT NULL,
    `value` TEXT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `system_setting_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `login_attempt` (
    `id` VARCHAR(191) NOT NULL,
    `normalizedUsername` VARCHAR(191) NOT NULL,
    `failedAttempts` INTEGER NOT NULL DEFAULT 0,
    `lastAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `login_attempt_normalizedUsername_key`(`normalizedUsername`),
    INDEX `login_attempt_normalizedUsername_idx`(`normalizedUsername`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `handover` ADD CONSTRAINT `handover_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `handoveritem` ADD CONSTRAINT `handoveritem_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `issue` ADD CONSTRAINT `issue_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `amt_issue` ADD CONSTRAINT `amt_issue_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `amt_issue` ADD CONSTRAINT `amt_issue_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `photo` ADD CONSTRAINT `photo_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_targetUserId_fkey` FOREIGN KEY (`targetUserId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_request` ADD CONSTRAINT `password_reset_request_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_request` ADD CONSTRAINT `password_reset_request_resetByAdminId_fkey` FOREIGN KEY (`resetByAdminId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_notification_log` ADD CONSTRAINT `email_notification_log_adminId_fkey` FOREIGN KEY (`adminId`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_notification_log` ADD CONSTRAINT `email_notification_log_handoverId_fkey` FOREIGN KEY (`handoverId`) REFERENCES `handover`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
