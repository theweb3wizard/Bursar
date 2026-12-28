// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Local fixture only. Implements the one transfer overload exercised by the SDK.
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

contract Fixture is ERC20, EIP712 {
    mapping(address => mapping(bytes32 => bool)) public authorizationState;

    constructor(address buyer) ERC20("Bursar Test", "LAB") EIP712("Bursar Test", "1") {
        require(block.chainid == 31337);
        _mint(buyer, 100000);
    }

    function transferWithAuthorization(
        address from, address to, uint256 value, uint256 validAfter,
        uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s
    ) external {
        require(block.timestamp > validAfter && block.timestamp < validBefore);
        require(!authorizationState[from][nonce]);
        bytes32 typeHash = keccak256("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)");
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(typeHash, from, to, value, validAfter, validBefore, nonce)));
        require(ECDSA.recover(digest, v, r, s) == from);
        authorizationState[from][nonce] = true;
        _transfer(from, to, value);
    }
}
