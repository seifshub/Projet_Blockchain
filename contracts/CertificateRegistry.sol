// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title Registry of diploma fingerprints
/// @notice Records the SHA-256 fingerprint of diplomas, issued one by one or as a
/// batch (Merkle root of a whole class), and their revocation. Neither the PDF files
/// nor any personal data are stored.
/// @dev Roles:
/// - ADMIN is OpenZeppelin's DEFAULT_ADMIN_ROLE, given to the deploying account (the
///   ministry). It approves and removes issuers.
/// - ISSUER_ROLE (the university) issues and revokes diplomas.
/// Reading needs no role, no transaction and no gas.
///
/// Merkle convention (must be identical in app/merkle.js):
/// - leaf  = keccak256(keccak256(abi.encode(fingerprint)))
/// - nodes = keccak256 of the two children sorted in ascending order
/// Hashing leaves twice prevents an inner node from being passed off as a diploma.
contract CertificateRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    enum Status {
        Unknown,
        Valid,
        Revoked
    }

    /// @dev A fixed list rather than free text, so that nobody can write a student's
    /// name on the blockchain by mistake.
    enum RevocationReason {
        IssuedInError,
        Fraud,
        AdministrativeDecision,
        Other
    }

    struct Certificate {
        address issuer;
        uint64 issuedAt;
    }

    struct Batch {
        bytes32 root;
        address issuer;
        uint64 issuedAt;
        uint32 size; // declared by the issuer, cannot be checked from the root
    }

    struct Revocation {
        address revokedBy;
        uint64 revokedAt;
        RevocationReason reason;
    }

    /// @notice Diplomas issued individually. issuedAt is 0 if there is none.
    mapping(bytes32 fingerprint => Certificate) public certificates;

    /// @notice Batches, numbered from 1.
    mapping(uint256 batchId => Batch) public batches;

    /// @notice Batch identifier of a Merkle root, 0 if the root is not registered.
    mapping(bytes32 root => uint256 batchId) public batchIdOf;

    /// @notice Revocations, for both individual and batch diplomas. revokedAt is 0 if
    /// the diploma is not revoked.
    mapping(bytes32 fingerprint => Revocation) public revocations;

    uint256 public batchCount;

    event CertificateIssued(bytes32 indexed fingerprint, address indexed issuer);
    event BatchIssued(uint256 indexed batchId, bytes32 indexed root, address indexed issuer, uint32 size);
    event CertificateRevoked(bytes32 indexed fingerprint, address indexed revokedBy, RevocationReason reason);

    error EmptyFingerprint();
    error EmptyBatch();
    error AlreadyIssued(bytes32 fingerprint);
    error BatchAlreadyIssued(uint256 batchId);
    error NotIssued(bytes32 fingerprint);
    error NotInBatch(uint256 batchId, bytes32 fingerprint);
    error AlreadyRevoked(bytes32 fingerprint);

    /// @param issuer Account of the university, which receives ISSUER_ROLE.
    constructor(address issuer) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ISSUER_ROLE, issuer);
    }

    // ---------------------------------------------------------------- Issuance

    /// @notice Registers one diploma.
    function issue(bytes32 fingerprint) external onlyRole(ISSUER_ROLE) {
        if (fingerprint == bytes32(0)) revert EmptyFingerprint();
        if (certificates[fingerprint].issuedAt != 0) revert AlreadyIssued(fingerprint);
        // A diploma revoked in a batch cannot come back through individual issuance.
        if (_isRevoked(fingerprint)) revert AlreadyRevoked(fingerprint);

        certificates[fingerprint] = Certificate(msg.sender, uint64(block.timestamp));
        emit CertificateIssued(fingerprint, msg.sender);
    }

    /// @notice Registers a class through the Merkle root of its diplomas.
    /// @param size Number of diplomas in the batch.
    /// @return batchId Identifier to give to the graduates with their proof.
    function issueBatch(bytes32 root, uint32 size) external onlyRole(ISSUER_ROLE) returns (uint256 batchId) {
        if (root == bytes32(0) || size == 0) revert EmptyBatch();
        if (batchIdOf[root] != 0) revert BatchAlreadyIssued(batchIdOf[root]);

        batchId = ++batchCount;
        batches[batchId] = Batch(root, msg.sender, uint64(block.timestamp), size);
        batchIdOf[root] = batchId;
        emit BatchIssued(batchId, root, msg.sender, size);
    }

    // -------------------------------------------------------------- Revocation

    /// @notice Revokes a diploma issued individually.
    function revoke(bytes32 fingerprint, RevocationReason reason) external onlyRole(ISSUER_ROLE) {
        if (certificates[fingerprint].issuedAt == 0) revert NotIssued(fingerprint);
        _revoke(fingerprint, reason);
    }

    /// @notice Revokes one diploma of a batch. The other diplomas stay valid.
    /// @param proof Merkle proof showing that the diploma belongs to the batch.
    function revokeInBatch(
        uint256 batchId,
        bytes32 fingerprint,
        bytes32[] calldata proof,
        RevocationReason reason
    ) external onlyRole(ISSUER_ROLE) {
        if (!_isInBatch(batchId, fingerprint, proof)) revert NotInBatch(batchId, fingerprint);
        _revoke(fingerprint, reason);
    }

    // ------------------------------------------------------------ Verification

    /// @notice Status of a diploma issued individually.
    /// @dev Also returns Revoked for a revoked batch diploma, even without its proof.
    function verify(bytes32 fingerprint) external view returns (Status) {
        if (_isRevoked(fingerprint)) return Status.Revoked;
        return certificates[fingerprint].issuedAt != 0 ? Status.Valid : Status.Unknown;
    }

    /// @notice Status of a diploma issued in a batch. Unknown if the proof is wrong.
    function verifyInBatch(
        uint256 batchId,
        bytes32 fingerprint,
        bytes32[] calldata proof
    ) external view returns (Status) {
        if (!_isInBatch(batchId, fingerprint, proof)) return Status.Unknown;
        return _isRevoked(fingerprint) ? Status.Revoked : Status.Valid;
    }

    /// @notice Merkle leaf of a diploma, as defined by the convention above.
    function leafOf(bytes32 fingerprint) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(fingerprint))));
    }

    // ---------------------------------------------------------------- Internal

    function _isRevoked(bytes32 fingerprint) private view returns (bool) {
        return revocations[fingerprint].revokedAt != 0;
    }

    function _isInBatch(
        uint256 batchId,
        bytes32 fingerprint,
        bytes32[] calldata proof
    ) private view returns (bool) {
        bytes32 root = batches[batchId].root;
        return root != bytes32(0) && MerkleProof.verifyCalldata(proof, root, leafOf(fingerprint));
    }

    function _revoke(bytes32 fingerprint, RevocationReason reason) private {
        if (_isRevoked(fingerprint)) revert AlreadyRevoked(fingerprint);
        revocations[fingerprint] = Revocation(msg.sender, uint64(block.timestamp), reason);
        emit CertificateRevoked(fingerprint, msg.sender, reason);
    }
}
