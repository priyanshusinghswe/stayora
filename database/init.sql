-- ============================================================================
-- Stayora Database Schema & Master Amenities
-- ============================================================================

-- 1. Users (Guests, Hosts, Admins)
CREATE TABLE users (
  ID VARCHAR(255) PRIMARY KEY,
  NAME VARCHAR(255) NOT NULL,
  EMAIL VARCHAR(255) NOT NULL UNIQUE,
  PASSWORD VARCHAR(255),
  ROLE ENUM('guest', 'host', 'admin') DEFAULT 'guest',
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  GOOGLE_ID VARCHAR(255) UNIQUE,
  GITHUB_ID VARCHAR(255) UNIQUE,
  FACEBOOK_ID VARCHAR(255) UNIQUE,
  IS_VERIFIED TINYINT(1) NOT NULL DEFAULT 0,
  phone VARCHAR(20),
  avatar_url VARCHAR(500),
  is_host_verified TINYINT(1) NOT NULL DEFAULT 0,
  session_version INT NOT NULL DEFAULT 1
);

-- 2. Master Amenities
CREATE TABLE amenities (
  ID VARCHAR(255) PRIMARY KEY,
  NAME VARCHAR(255) NOT NULL UNIQUE,
  CATEGORY VARCHAR(100),
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Properties
CREATE TABLE properties (
  ID VARCHAR(256) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  image VARCHAR(500),
  PROPERTY_TYPE ENUM('hotel', 'resort', 'hostel', 'guesthouse', 'villa', 'apartment') NOT NULL,
  BATHROOMS INT,
  price_per_night DECIMAL(10, 2) NOT NULL,
  location VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  pincode VARCHAR(10),
  latitude DECIMAL(10, 7),
  longitude DECIMAL(10, 7),
  AVAILABILITY_STATUS ENUM('available', 'reserved', 'unavailable') DEFAULT 'available',
  verification_status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
  total_rooms INT,
  max_guests INT NOT NULL DEFAULT 1,
  check_in_time TIME DEFAULT '12:00:00',
  check_out_time TIME DEFAULT '11:00:00',
  cancellation_policy TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  HOST_ID VARCHAR(255),
  verified_by_admin_user_id VARCHAR(255),
  verified_at TIMESTAMP NULL,
  rejection_reason TEXT,
  verification_doc_url VARCHAR(500),
  walkthrough_video_url VARCHAR(500),
  deleted_at TIMESTAMP NULL,
  INDEX idx_properties_active (deleted_at, verification_status),
  FOREIGN KEY (HOST_ID) REFERENCES users(ID),
  FOREIGN KEY (verified_by_admin_user_id) REFERENCES users(ID) ON DELETE SET NULL
);

-- 4. Property Images
CREATE TABLE property_images (
  ID VARCHAR(255) PRIMARY KEY,
  property_id VARCHAR(256),
  IMAGE_URL VARCHAR(500) NOT NULL,
  FOREIGN KEY (property_id) REFERENCES properties(ID) ON DELETE CASCADE
);

-- 5. Property Amenities
CREATE TABLE property_amenities (
  ID VARCHAR(255) PRIMARY KEY,
  property_id VARCHAR(256),
  AMENITY_ID VARCHAR(255) NOT NULL,
  UNIQUE (property_id, AMENITY_ID),
  FOREIGN KEY (property_id) REFERENCES properties(ID) ON DELETE CASCADE,
  FOREIGN KEY (AMENITY_ID) REFERENCES amenities(ID)
);

-- 6. Rooms
CREATE TABLE rooms (
  ID VARCHAR(255) PRIMARY KEY,
  property_id VARCHAR(256),
  ROOM_TYPE VARCHAR(255) NOT NULL,
  DESCRIPTION TEXT,
  CAPACITY INT NOT NULL,
  TOTAL_ROOMS INT NOT NULL,
  PRICE_PER_NIGHT DECIMAL(10, 2) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  INDEX idx_rooms_active (property_id, deleted_at),
  FOREIGN KEY (property_id) REFERENCES properties(ID) ON DELETE CASCADE
);

-- 7. Room Images
CREATE TABLE room_images (
  ID VARCHAR(255) PRIMARY KEY,
  ROOM_ID VARCHAR(255) NOT NULL,
  IMAGE_URL VARCHAR(500) NOT NULL,
  FOREIGN KEY (ROOM_ID) REFERENCES rooms(ID)
);

-- 8. Room Amenities
CREATE TABLE room_amenities (
  ID VARCHAR(255) PRIMARY KEY,
  ROOM_ID VARCHAR(255) NOT NULL,
  AMENITY_ID VARCHAR(255) NOT NULL,
  UNIQUE (ROOM_ID, AMENITY_ID),
  FOREIGN KEY (ROOM_ID) REFERENCES rooms(ID),
  FOREIGN KEY (AMENITY_ID) REFERENCES amenities(ID)
);

-- 9. Bookings
CREATE TABLE bookings (
  ID VARCHAR(255) PRIMARY KEY,
  USER_ID VARCHAR(255) NOT NULL,
  ROOM_ID VARCHAR(255) NOT NULL,
  CHECK_IN_DATE DATE NOT NULL,
  CHECK_OUT_DATE DATE NOT NULL,
  GUESTS INT NOT NULL,
  rooms_count INT NOT NULL DEFAULT 1,
  TOTAL_AMOUNT DECIMAL(10, 2) NOT NULL,
  STATUS ENUM('pending', 'confirmed', 'cancelled', 'completed', 'expired') DEFAULT 'pending',
  hold_expires_at TIMESTAMP NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  cancellation_policy TEXT,
  INDEX idx_bookings_room_status_dates (ROOM_ID, STATUS, CHECK_IN_DATE, CHECK_OUT_DATE),
  INDEX idx_bookings_pending_hold (STATUS, hold_expires_at),
  FOREIGN KEY (USER_ID) REFERENCES users(ID),
  FOREIGN KEY (ROOM_ID) REFERENCES rooms(ID)
);

-- 10. Payments
CREATE TABLE payments (
  ID VARCHAR(255) PRIMARY KEY,
  BOOKING_ID VARCHAR(255) NOT NULL,
  AMOUNT DECIMAL(10, 2) NOT NULL,
  PAYMENT_METHOD ENUM('upi', 'card', 'net_banking', 'wallet', 'cash'),
  PAYMENT_STATUS ENUM('pending', 'success', 'failed', 'refunded') DEFAULT 'pending',
  TRANSACTION_ID VARCHAR(255) UNIQUE,
  razorpay_order_id VARCHAR(100) UNIQUE,
  razorpay_signature VARCHAR(255),
  refund_id VARCHAR(100),
  refund_amount DECIMAL(10, 2),
  refunded_at TIMESTAMP NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (BOOKING_ID) REFERENCES bookings(ID)
);

-- 11. Reviews
CREATE TABLE review (
  ID VARCHAR(255) PRIMARY KEY,
  USER_ID VARCHAR(255) NOT NULL,
  property_id VARCHAR(256),
  BOOKING_ID VARCHAR(255) NOT NULL UNIQUE,
  RATING INT NOT NULL CHECK (RATING BETWEEN 1 AND 5),
  COMMENT TEXT,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (property_id) REFERENCES properties(ID) ON DELETE CASCADE,
  FOREIGN KEY (USER_ID) REFERENCES users(ID),
  FOREIGN KEY (BOOKING_ID) REFERENCES bookings(ID)
);

-- 12. Wishlists
CREATE TABLE wishlists (
  USER_ID VARCHAR(255) NOT NULL,
  property_id VARCHAR(256) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (USER_ID, property_id),
  FOREIGN KEY (USER_ID) REFERENCES users(ID) ON DELETE CASCADE,
  FOREIGN KEY (property_id) REFERENCES properties(ID) ON DELETE CASCADE
);

-- Master Amenities (used in Host Listing & Room forms)
INSERT INTO amenities (ID, NAME, CATEGORY) VALUES
  ('5c374590-4908-4e4a-bd38-ccd68d493d72', '24/7 Front Desk', 'property'),
  ('5c7e3ae7-86ae-458f-a180-0e8f22d5c37d', 'Airport Shuttle', 'property'),
  ('2f65288a-a5d8-48ee-b122-3a068a8a719a', 'EV Charging', 'property'),
  ('002984cd-2489-4c0b-a773-8c1755b290de', 'Fitness Center', 'property'),
  ('b4aba1c8-5306-4d55-a60d-e9b65d27bd79', 'Free Parking', 'property'),
  ('a5cf079d-545d-422e-83c6-b5a23b82019c', 'Free Wi-Fi', 'property'),
  ('df9b7976-5edc-4b8a-90d8-eb4f4fe05cbd', 'Garden & Terrace', 'property'),
  ('4a327104-8fc3-4eb8-a5ee-db296e77b33f', 'On-site Restaurant', 'property'),
  ('e403aa38-efd8-45c7-8cca-f35a6c372fde', 'Pet Friendly', 'property'),
  ('a8f0c9dc-311c-466a-af05-63c71d7363f9', 'Power Backup', 'property'),
  ('2b2f040b-925e-4e3c-b7c4-7fa14a0bbdfe', 'Room Service', 'property'),
  ('cdba62da-2e5f-468c-a3b6-f376f4e5bf2b', 'Security & CCTV', 'property'),
  ('665bd6fa-def7-4d25-a8d2-2df7ec514033', 'Spa & Wellness', 'property'),
  ('96bd55d2-686c-4596-b8eb-b40fdf4799ff', 'Swimming Pool', 'property'),
  ('13e017d0-38fe-460c-980f-071c2f77365a', 'Air Conditioning', 'room'),
  ('ec035a97-e062-4ab6-a6e4-f739aad5925c', 'Bathtub', 'room'),
  ('ee9f8916-fe5e-4469-a191-2a6275bf6545', 'Coffee & Tea Maker', 'room'),
  ('5b61a3f3-1dfe-4d6a-accd-a558f55e493e', 'Dedicated Workspace', 'room'),
  ('5232ec13-8f20-4784-abb1-24534acf8b38', 'In-Room Safe', 'room'),
  ('15488980-c5a4-4bde-87e5-3455306591a9', 'Kitchenette', 'room'),
  ('2b0baccf-9d29-4e5e-8f49-085d0aca42b7', 'Mini Bar', 'room'),
  ('2dacbce3-964d-4f6c-abe3-3734046350e4', 'Private Balcony', 'room'),
  ('16d31ea7-905f-4697-8892-657cf5e8827f', 'Rain Shower', 'room'),
  ('d84b9258-d6e0-4c2f-8f2a-8c8216e0b7b6', 'Smart TV', 'room');
