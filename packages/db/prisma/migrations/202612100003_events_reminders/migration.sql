-- AlterTable
ALTER TABLE `usersettings` ADD COLUMN `emailReminders` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `pushReminders` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `Event` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `categoryId` CHAR(36) NULL,
    `title` VARCHAR(150) NOT NULL,
    `description` TEXT NOT NULL,
    `location` VARCHAR(200) NOT NULL,
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `startLocal` VARCHAR(16) NOT NULL,
    `endLocal` VARCHAR(16) NOT NULL,
    `timeZone` VARCHAR(100) NOT NULL,
    `recurrence` ENUM('NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY') NOT NULL DEFAULT 'NONE',
    `repeatUntil` CHAR(10) NULL,
    `offsets` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Event_userId_deletedAt_createdAt_idx`(`userId`, `deletedAt`, `createdAt`),
    UNIQUE INDEX `Event_userId_id_key`(`userId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventOccurrence` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `eventId` CHAR(36) NOT NULL,
    `revision` INTEGER NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `endsAt` DATETIME(3) NOT NULL,
    `completedAt` DATETIME(3) NULL,

    INDEX `EventOccurrence_userId_startsAt_idx`(`userId`, `startsAt`),
    INDEX `EventOccurrence_userId_endsAt_idx`(`userId`, `endsAt`),
    INDEX `EventOccurrence_userId_eventId_idx`(`userId`, `eventId`),
    UNIQUE INDEX `EventOccurrence_userId_id_key`(`userId`, `id`),
    UNIQUE INDEX `EventOccurrence_eventId_revision_startsAt_key`(`eventId`, `revision`, `startsAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Reminder` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `occurrenceId` CHAR(36) NOT NULL,
    `offsetMinutes` INTEGER NOT NULL,
    `dueAt` DATETIME(3) NOT NULL,
    `processedAt` DATETIME(3) NULL,

    INDEX `Reminder_processedAt_dueAt_idx`(`processedAt`, `dueAt`),
    INDEX `Reminder_userId_occurrenceId_idx`(`userId`, `occurrenceId`),
    UNIQUE INDEX `Reminder_occurrenceId_offsetMinutes_key`(`occurrenceId`, `offsetMinutes`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Notification` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `eventId` CHAR(36) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL,
    `offsetMinutes` INTEGER NOT NULL,
    `title` VARCHAR(150) NOT NULL,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Notification_userId_createdAt_id_idx`(`userId`, `createdAt`, `id`),
    UNIQUE INDEX `Notification_userId_id_key`(`userId`, `id`),
    UNIQUE INDEX `Notification_eventId_startsAt_offsetMinutes_key`(`eventId`, `startsAt`, `offsetMinutes`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PushSubscription` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `endpoint` VARCHAR(2048) NOT NULL,
    `endpointHash` CHAR(64) NOT NULL,
    `p256dh` VARCHAR(100) NOT NULL,
    `auth` VARCHAR(40) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PushSubscription_endpointHash_key`(`endpointHash`),
    INDEX `PushSubscription_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `NotificationDelivery` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `notificationId` CHAR(36) NOT NULL,
    `channel` ENUM('PUSH', 'EMAIL') NOT NULL,
    `destination` CHAR(36) NOT NULL,
    `state` ENUM('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `availableAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leaseUntil` DATETIME(3) NULL,
    `leaseToken` CHAR(36) NULL,
    `providerId` VARCHAR(200) NULL,
    `lastOutcome` VARCHAR(60) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `NotificationDelivery_state_availableAt_idx`(`state`, `availableAt`),
    INDEX `NotificationDelivery_state_leaseUntil_idx`(`state`, `leaseUntil`),
    INDEX `NotificationDelivery_userId_notificationId_idx`(`userId`, `notificationId`),
    UNIQUE INDEX `NotificationDelivery_notificationId_channel_destination_key`(`notificationId`, `channel`, `destination`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DeliveryAttempt` (
    `deliveryId` CHAR(36) NOT NULL,
    `number` INTEGER NOT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `endedAt` DATETIME(3) NULL,
    `outcome` VARCHAR(60) NULL,

    PRIMARY KEY (`deliveryId`, `number`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Event` ADD CONSTRAINT `Event_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Event` ADD CONSTRAINT `Event_userId_categoryId_fkey` FOREIGN KEY (`userId`, `categoryId`) REFERENCES `CalendarCategory`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `EventOccurrence` ADD CONSTRAINT `EventOccurrence_userId_eventId_fkey` FOREIGN KEY (`userId`, `eventId`) REFERENCES `Event`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Reminder` ADD CONSTRAINT `Reminder_userId_occurrenceId_fkey` FOREIGN KEY (`userId`, `occurrenceId`) REFERENCES `EventOccurrence`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Notification` ADD CONSTRAINT `Notification_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PushSubscription` ADD CONSTRAINT `PushSubscription_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `NotificationDelivery` ADD CONSTRAINT `NotificationDelivery_userId_notificationId_fkey` FOREIGN KEY (`userId`, `notificationId`) REFERENCES `Notification`(`userId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `DeliveryAttempt` ADD CONSTRAINT `DeliveryAttempt_deliveryId_fkey` FOREIGN KEY (`deliveryId`) REFERENCES `NotificationDelivery`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
